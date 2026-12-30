import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { DEPANNAGE } from "./depannage";
import { AGENT_TOOLS, buildAgentInstructions, PAGES_CONNUES, parseArgs, runAgentTurn } from "./saas-agent";
import { ilYa, keywords, lireRemplissage, readHours, readText, resoudreMontrer, trouverRouteur, tunnelMuet } from "./saas-agent-args";
import { motsAppris } from "./memoire-texte";
import { indices } from "./transcription";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";

type Sent = { messages: { role: string; content: string; tool_call_id?: string }[]; tool_choice: string; tools: { function: { name: string } }[] };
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
  // Le rappel de la personne suit toujours les lectures, sans s'accumuler.
  assert.deepEqual(sent[1].messages.map((m) => m.role), ["system", "user", "assistant", "tool", "system"]);
  assert.deepEqual(sent[1].messages[3], { role: "tool", name: "etat_routeurs", tool_call_id: "t1", content: '{"ok":1}' });
});

test("la balise d'émotion ne s'affiche pas : elle part à côté, pour la voix", async () => {
  fakeMistral({ content: "[ton:calme]\nJe comprends." });
  const fin = await runAgentTurn("x", question, async () => ({ resultat: 1 }));
  assert.deepEqual([fin.ton, fin.reply], ["calme", "Je comprends."]);
});

test("une fonction qui échoue ne casse pas la conversation, et la boucle est bornée", async () => {
  fakeMistral(...Array.from({ length: 9 }, () => ask("etat_routeurs", "pas du json")));
  const { reply } = await runAgentTurn("x", question, async () => { throw new Error("base injoignable"); });
  assert.equal(sent.length, 7);
  assert.equal(sent[6].tool_choice, "none");
  // La consigne de conclure n'agit qu'en DERNIER message, et seulement au dernier tour.
  assert.match(sent[6].messages.at(-1)!.content, /Lectures terminées/);
  assert.equal(sent[5].messages.filter((m) => m.role === "system").length, 2);
  assert.doesNotMatch(sent[5].messages.at(-1)!.content, /Lectures terminées/);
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

test("un redémarrage annoncé sans bouton est réclamé, une phrase ordinaire ne l'est pas", async () => {
  const carte = { type: "correctif" as const, routerId: "r1", routeur: "GARE", correctif: "redemarrage" as const };
  for (const faux of ["J'ai lancé le redémarrage du routeur GARE.", "Dites « oui, redémarre » pour confirmer.", "Say “yes, restart” to confirm."]) {
    fakeMistral({ content: faux }, ask("proposer_correctif", "{}"), { content: "41 clients seront coupés." });
    assert.deepEqual((await runAgentTurn("x", question, async () => ({ resultat: 1, carte }))).cartes, [carte], faux);
  }
  sent = [];
  fakeMistral({ content: "Le routeur redémarre tout seul la nuit ; lequel voulez-vous redémarrer ?" });
  await runAgentTurn("x", question, async () => ({ resultat: 1 }));
  assert.equal(sent.length, 1);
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
  assert.deepEqual(sent[1].messages.slice(3, -1).map((m) => m.tool_call_id), ["a", "b", "c", "d", "e"]);
  assert.match(sent[1].messages.at(-2)!.content, /Pas lu/);
});

test("chaque correctif cité par la base de dépannage existe", () => {
  const base = buildAgentInstructions([]).split("## Base de dépannage")[1];
  const cites = [...base.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]);
  assert.ok(cites.length > 15);
  for (const nom of cites) assert.ok(Object.hasOwn(ROUTER_FIXES, nom), nom);
});

test("chaque page citée par la base existe, et montrer_bouton peut y envoyer", () => {
  const app = new URL("../../app/", import.meta.url);
  const existe = (page: string) => existsSync(new URL(`.${page}/page.tsx`, app));
  for (const page of PAGES_CONNUES) assert.ok(existe(page), page);
  const citees = [...new Set(DEPANNAGE.match(/\/(?:admin|auth)(?:\/[a-z-]+)*/g))];
  assert.ok(citees.length > 15);
  for (const page of citees) assert.ok(page.startsWith("/auth/") ? existe(page) : PAGES_CONNUES.has(page), page);
});

test("chaque geste d'Entretien cité porte le nom de son bouton, dans l'onglet qui l'affiche", () => {
  const lire = (nom: string) => readFileSync(new URL(`../../app/admin/router/[id]/${nom}`, import.meta.url), "utf8");
  const panneau = lire("MaintenancePanel.tsx");
  assert.match(lire("RouterDetailTabs.tsx"), /key: "diagnostic", label: "Santé"/);
  const chemins = [...DEPANNAGE.matchAll(/Santé > Entretien(?: > Zone sensible)? > ([^.;(]+)/g)].map((m) => m[1].trim());
  const boutons = [...DEPANNAGE.matchAll(/« (Réparer l’[^»]+?) »/g)].map((m) => m[1]);
  assert.ok(chemins.length >= 4 && new Set(boutons).size === 2);
  for (const nom of [...chemins, ...boutons]) assert.ok(panneau.includes(`tr("${nom}")`), nom);
  // L'ancien bouton « Maintenance » de l'en-tête n'existe plus.
  assert.doesNotMatch(buildAgentInstructions([]), /Maintenance/);
});

test("les pannes du quotidien ont une fiche, dites aussi comme à Abidjan", () => {
  for (const dit of [
    "Les tickets ne coupent plus", "forfait(s) sans expiration ni vente", "Rapport des ventes vide", "mets deux mégas", "Ça coupe coupe", "Le Starlink est fini",
    "Ça chauffe trop", "Auto-setup payé mais pas lancé", "Conflit d'adressage", "mode pont", "Roaming", "Code vendu par un agent", "Bloquer des sites",
    "Mot de passe du compte oublié", "Un employé ne voit pas", "Retirer ses gains", "Alertes pas reçues", "Vérification d'identité", "Menu simple",
  ]) assert.ok(DEPANNAGE.includes(dit), dit);
});

test("un routeur nommé à l'oral est retrouvé, un nom ambigu ne l'est pas", () => {
  const parc = [{ name: "HSPT-ADJA" }, { name: "HSPT-ADJA-2" }, { name: "MOSQUÉE WIFI" }];
  assert.equal(trouverRouteur(parc, "hspt adja")?.name, "HSPT-ADJA");
  assert.equal(trouverRouteur(parc, "mosquee")?.name, "MOSQUÉE WIFI");
  assert.equal(trouverRouteur(parc, "hspt"), null);
  assert.equal(trouverRouteur(parc, ""), null);
  assert.equal(trouverRouteur(parc.slice(0, 1), "")?.name, "HSPT-ADJA");
});

test("un nom mal écrit par le micro retrouve le routeur qui sonne pareil, sans en confondre deux", () => {
  const parc = ["GBÊKÊ-WIFI", "KPOUÈBO", "HSPT-DJEKANOU", "BAKERY", "GARE"].map((name) => ({ name }));
  for (const [dit, vrai] of [["béké", "GBÊKÊ-WIFI"], ["pouebo", "KPOUÈBO"], ["hotspot jekanou", "HSPT-DJEKANOU"], ["Diékanou", "HSPT-DJEKANOU"], ["gare", "GARE"]])
    assert.equal(trouverRouteur(parc, dit)?.name, vrai, dit);
  for (const dit of ["marché", "wifi"]) assert.equal(trouverRouteur(parc, dit)?.name ?? null, dit === "wifi" ? "GBÊKÊ-WIFI" : null, dit);
  assert.equal(trouverRouteur([{ name: "GBÊKÊ" }, { name: "BÉKÉ" }], "bekke"), null);
});

test("indices du micro : les routeurs du compte d'abord, cent au plus", () => {
  const liste = indices([...Array.from({ length: 60 }, (_, i) => `ZONE ${i}`), ""]);
  assert.equal(liste[0], "ZONE 0");
  assert.ok(liste.length <= 100 && liste.includes("gbonhi") && liste.includes("Adjamé"), String(liste.length));
  // Un mot corrigé par l'utilisateur passe devant tout le reste.
  assert.deepEqual(motsAppris(["Mot : « Djékanou » = une ville", "Ne pas redémarrer « GARE » le soir"]), ["Djékanou"]);
  assert.equal(indices(["GARE"], ["Djékanou"])[0], "Djékanou");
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

const ecran = {
  etape: "Étape 3 sur 4",
  etat: "",
  champs: [
    { id: "nom_hotspot", libelle: "Nom du hotspot", valeur: "", aide: "", options: [] },
    { id: "modele", libelle: "Modèle", valeur: "", aide: "", options: ["BAMBA-WIFI", "GARE"] },
  ],
};

test("cases dictées : un choix approchant est reconnu, une case ou un choix inconnu est refusé", () => {
  assert.deepEqual(
    lireRemplissage(ecran, [{ champ: "nom_hotspot", valeur: " MIRADOR " }, { champ: "modele", valeur: "bamba wifi" }]),
    { remplies: [{ champ: "nom_hotspot", valeur: "MIRADOR" }, { champ: "modele", valeur: "BAMBA-WIFI" }], refus: [] },
  );
  const { remplies, refus } = lireRemplissage(ecran, [{ champ: "mot_de_passe", valeur: "x" }, { champ: "modele", valeur: "lune" }, null, 3]);
  assert.deepEqual(remplies, []);
  assert.equal(refus.length, 4);
  assert.deepEqual(lireRemplissage(ecran, "n'importe quoi"), { remplies: [], refus: [] });
});

test("le formulaire ouvert donne l'outil, remplit par une carte, et n'atteint jamais les fonctions du compte", async () => {
  fakeMistral(ask("remplir_formulaire", JSON.stringify({ valeurs: [{ champ: "nom_hotspot", valeur: "MIRADOR" }] })), { content: "C'est écrit." });
  const { cartes } = await runAgentTurn(buildAgentInstructions([], new Date(), { formulaire: ecran, vocal: true }), question, async () => assert.fail("fonction du compte appelée"), undefined, ecran);
  assert.deepEqual(cartes, [{ type: "remplissage", valeurs: [{ champ: "nom_hotspot", valeur: "MIRADOR" }] }]);
  assert.ok(sent[0].tools.some((t) => t.function.name === "remplir_formulaire"));
  assert.match(sent[0].messages[0].content, /nom_hotspot — Nom du hotspot : vide/);
  // Sans formulaire à l'écran, l'outil n'existe pas.
  assert.ok(!AGENT_TOOLS.some((t) => t.function.name === "remplir_formulaire"));
});

test("ilYa : minutes, heures, puis jours", () => {
  const t = Date.UTC(2026, 11, 24, 12);
  assert.deepEqual([17, 180, 13 * 1440].map((min) => ilYa(new Date(t - min * 60_000), t)), ["17 min", "3 h", "13 jours"]);
  assert.equal(ilYa(null), "inconnu");
});

test("tunnelMuet : silence prolongé ou jamais vu ; relais illisible, on essaie quand même", () => {
  const t = Date.UTC(2026, 11, 24, 12);
  assert.deepEqual([t - 3 * 60_000, t - 11 * 60_000, null, undefined].map((vu) => tunnelMuet(vu, t)), [false, true, true, false]);
});

test("montrer : un bouton de la page doit exister ; ailleurs, la page est donnée avec lui", () => {
  const page = { page: "/admin/packages", boutons: ["Nouveau forfait", "Modifier 1 h", "Modifier 24 h"] };
  assert.deepEqual(resoudreMontrer(page, "nouveau FORFAIT", ""), { bouton: "Nouveau forfait" });
  assert.deepEqual(resoudreMontrer(page, "Nouveau", "/admin/packages"), { bouton: "Nouveau forfait" });
  assert.deepEqual(resoudreMontrer(page, "Créer des tickets", "/admin/vouchers"), { bouton: "Créer des tickets", page: "/admin/vouchers" });
  assert.deepEqual(resoudreMontrer({ page: "/admin", boutons: ["Forfaits"] }, "Forfaits", "/admin/packages"), { bouton: "Forfaits" });
  assert.deepEqual(resoudreMontrer({ page: "/admin/router/a", boutons: ["Maintenance"] }, "Maintenance", "/admin/router/b"), { bouton: "Maintenance", page: "/admin/router/b" });
  for (const faux of ["Modifier", "Supprimer tout", "?"]) assert.ok("erreur" in resoudreMontrer(page, faux, ""), faux);
  assert.ok("erreur" in resoudreMontrer(null, "Santé", ""));
  assert.ok(PAGES_CONNUES.has("/admin/router/backups") && PAGES_CONNUES.has("/admin") && !PAGES_CONNUES.has("/admin/"));
  assert.match(buildAgentInstructions([], new Date(), { ecran: page }), /Page ouverte : \/admin\/packages\. .*« Nouveau forfait »/);
});

test("caméra ouverte : consigne ajoutée seulement quand l'image vient d'elle", () => {
  assert.match(buildAgentInstructions([], new Date(), { vue: true }), /Sa caméra est ouverte[\s\S]*Un mot de passe ou un code visible ne se recopie pas/);
  assert.doesNotMatch(buildAgentInstructions([], new Date()), /Sa caméra est ouverte/);
});
