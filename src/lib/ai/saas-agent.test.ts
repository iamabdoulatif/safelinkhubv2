import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { AGENT_TOOLS, buildAgentInstructions, parseArgs, runAgentTurn } from "./saas-agent";
import { keywords, readHours, readText, trouverRouteur } from "./saas-agent-args";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";

type Sent = { messages: { role: string; content: string; tool_call_id?: string }[]; tool_choice: string };
const realFetch = globalThis.fetch;
let sent: Sent[] = [];

/** Faux Mistral : répond aux requêtes dans l'ordre donné. */
function fakeMistral(...answers: unknown[]) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ choices: [{ message: answers.shift() }] }), { status: 200 });
  }) as typeof fetch;
}
const ask = (name: string, args: string) => ({ content: "", tool_calls: [{ id: "t1", function: { name, arguments: args } }] });
const question = [{ role: "user" as const, content: "PBT est-il en ligne ?" }];

beforeEach(() => {
  sent = [];
  process.env.MISTRAL_API_KEY = "test";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.MISTRAL_API_KEY;
});

test("fonction demandée, exécutée ici, résultat renvoyé, réponse en texte", async () => {
  fakeMistral(ask("etat_routeurs", '{"nom":"PBT"}'), { content: [{ type: "text", text: "PBT est " }, { type: "text", text: "en ligne." }] });
  const seen: unknown[] = [];
  const { reply, cartes } = await runAgentTurn(buildAgentInstructions([{ q: "Q ?", a: "R." }]), question, async (n, a) => (seen.push([n, a]), { resultat: { ok: 1 } }));
  assert.deepEqual(seen, [["etat_routeurs", { nom: "PBT" }]]);
  assert.equal(reply, "PBT est en ligne.");
  assert.deepEqual(cartes, []);
  assert.deepEqual(sent[1].messages.map((m) => m.role), ["system", "user", "assistant", "tool"]);
  assert.deepEqual(sent[1].messages[3], { role: "tool", name: "etat_routeurs", tool_call_id: "t1", content: '{"ok":1}' });
});

test("une fonction qui échoue ne casse pas la conversation, et la boucle est bornée", async () => {
  fakeMistral(...Array.from({ length: 9 }, () => ask("etat_routeurs", "pas du json")));
  const { reply } = await runAgentTurn("x", question, async () => { throw new Error("base injoignable"); });
  assert.equal(sent.length, 7);
  assert.equal(sent[6].tool_choice, "none");
  // La consigne de conclure n'agit qu'en DERNIER message, et seulement au dernier tour.
  assert.match(sent[6].messages.at(-1)!.content, /Lectures terminées/);
  assert.equal(sent[5].messages.at(-1)!.role, "tool");
  assert.match(reply, /\/admin\/support/);
  assert.doesNotMatch(JSON.stringify(sent), /base injoignable/);
});

test("une carte va à l'écran, une seule fois, et jamais au modèle", async () => {
  const carte = { type: "acces" as const, routerId: "r1", routeur: "HSPT-DEMO", acces: "winbox" as const, ouvert: true };
  fakeMistral(ask("acces_routeur", "{}"), ask("acces_routeur", "{}"), { content: "Appuyez sur Afficher." });
  const etapes: string[] = [];
  const { cartes } = await runAgentTurn("x", question, async () => ({ resultat: { ok: 1 }, carte }), (nom) => etapes.push(nom));
  assert.deepEqual(cartes, [carte]);
  assert.deepEqual(etapes, ["acces_routeur", "acces_routeur"]);
  assert.doesNotMatch(JSON.stringify(sent), /r1/);
});

test("une carte annoncée sans être affichée est réclamée une fois, puis la réponse passe", async () => {
  const carte = { type: "correctif" as const, routerId: "r1", routeur: "GARE", correctif: "expiry-sweep" as const };
  const vide = { content: "Le correctif « Remettre le balayage en service » est prêt sous cette réponse." };
  fakeMistral(vide, ask("proposer_correctif", "{}"), { content: "Appuyez sur Appliquer." });
  assert.deepEqual((await runAgentTurn("x", question, async () => ({ resultat: 1, carte }))).cartes, [carte]);
  assert.match(sent[1].messages.at(-1)!.content, /n'est PAS affichée/);

  sent = [];
  fakeMistral(vide, vide);
  assert.equal((await runAgentTurn("x", question, async () => ({ resultat: 1 }))).reply, vide.content);
  assert.equal(sent.length, 2);
});

test("les lectures d'un même tour partent ensemble, quatre au plus, et chacune reçoit sa réponse", async () => {
  fakeMistral(
    { content: "", tool_calls: ["a", "b", "c", "d", "e"].map((id) => ({ id, function: { name: "diagnostic_routeur", arguments: "{}" } })) },
    { content: "Fini." },
  );
  let ouvertes = 0, pic = 0;
  await runAgentTurn("x", question, async () => {
    pic = Math.max(pic, ++ouvertes);
    await new Promise((r) => setTimeout(r, 5));
    ouvertes--;
    return { resultat: { ok: 1 } };
  });
  assert.equal(pic, 4);
  assert.deepEqual(sent[1].messages.slice(3).map((m) => m.tool_call_id), ["a", "b", "c", "d", "e"]);
  assert.match(sent[1].messages.at(-1)!.content, /Pas lu/);
});

test("chaque correctif cité par la base de dépannage existe", () => {
  const base = buildAgentInstructions([]).split("## Base de dépannage")[1];
  const cites = [...base.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]);
  assert.ok(cites.length > 15);
  for (const nom of cites) assert.ok(Object.hasOwn(ROUTER_FIXES, nom), nom);
});

test("un routeur nommé à l'oral est retrouvé, un nom ambigu ne l'est pas", () => {
  const parc = [{ name: "HSPT-ADJA" }, { name: "HSPT-ADJA-2" }, { name: "MOSQUÉE WIFI" }];
  assert.equal(trouverRouteur(parc, "hspt adja")?.name, "HSPT-ADJA");
  assert.equal(trouverRouteur(parc, "mosquee")?.name, "MOSQUÉE WIFI");
  assert.equal(trouverRouteur(parc, "hspt"), null);
  assert.equal(trouverRouteur(parc, ""), null);
  assert.equal(trouverRouteur(parc.slice(0, 1), "")?.name, "HSPT-ADJA");
});

test("les arguments du modèle ne sont jamais supposés bien formés", () => {
  assert.deepEqual(parseArgs("{"), {});
  assert.deepEqual(parseArgs("12"), {});
  assert.deepEqual(parseArgs({ a: 1 }), { a: 1 });
  assert.equal(readHours("abc"), 24);
  assert.equal(readHours(-3), 24);
  assert.equal(readHours(9999), 168);
  assert.equal(readText({ toString: () => "x" }, 5), "");
  assert.deepEqual(keywords("Comment faire une sauvegarde MikroTik ?"), ["sauvegarde", "mikrotik"]);
});

test("aucune fonction ne reçoit d'identifiant de compte : le périmètre vient de la session", () => {
  for (const { function: f } of AGENT_TOOLS) {
    for (const key of Object.keys(f.parameters.properties)) assert.doesNotMatch(key, /org|user|compte|id$/i, `${f.name}.${key}`);
  }
});
