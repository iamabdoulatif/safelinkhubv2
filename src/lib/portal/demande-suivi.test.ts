import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { etapeDue, type Suivi } from "./demande-etapes";

const T0 = new Date("2026-12-28T10:00:00Z");
const demande = (d: Partial<Suivi> = {}): Suivi => ({ status: "open", step: 0, phone: null, clientNotifiedAt: null, matchedAt: T0, enLigne: true, createdAt: T0, ...d });
const apres = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

test("étapes : alerte rattrapée, deux rappels, puis fermeture à 48 h", () => {
  assert.equal(etapeDue(demande(), apres(0.5)), null);
  assert.equal(etapeDue(demande(), apres(2)), "alerte");
  assert.equal(etapeDue(demande({ step: 1 }), apres(9)), null);
  assert.equal(etapeDue(demande({ step: 1 }), apres(11)), "rappel");
  assert.equal(etapeDue(demande({ step: 2 }), apres(30)), null);
  assert.equal(etapeDue(demande({ step: 2 }), apres(61)), "rappel");
  assert.equal(etapeDue(demande({ step: 3 }), apres(600)), null);
  assert.equal(etapeDue(demande({ step: 3 }), apres(48 * 60)), "expirer");
  assert.equal(etapeDue(demande({ status: "expired" }), apres(9999)), null);
});

test("aucun rappel la nuit : il part au matin", () => {
  const soir = demande({ step: 1, createdAt: new Date("2026-12-28T22:30:00Z") });
  assert.equal(etapeDue(soir, new Date("2026-12-29T02:00:00Z")), null);
  assert.equal(etapeDue(soir, new Date("2026-12-29T07:01:00Z")), "rappel");
});

test("le client est prévenu une fois, s'il a laissé un numéro", () => {
  assert.equal(etapeDue(demande({ status: "accepted", phone: "07" }), apres(5)), "client");
  assert.equal(etapeDue(demande({ status: "refused", phone: "07" }), apres(5)), "client");
  assert.equal(etapeDue(demande({ status: "accepted" }), apres(5)), null);
  assert.equal(etapeDue(demande({ status: "accepted", phone: "07", clientNotifiedAt: T0 }), apres(5)), null);
});

// ── Vraie route et vraie exécution ; base, SMS et e-mail remplacés ───────────
type Ligne = Suivi & { id: string; attempts: number; router: { name: string; orgId: string } };
const g = globalThis as typeof globalThis & { __s: { d: Ligne; perdue: boolean; mails: number; mailOk: boolean; telephone?: object; menage?: boolean; menageNumeros?: boolean; sms: { to: string; content: string }[] } };
const STUBS: Record<string, string> = {
  "./debloquer-ticket": "export const ticketDuTelephone = async () => globalThis.__s.telephone;",
  "./carnet-appareils": "export const menageAppareils = async () => { globalThis.__s.menage = true; };",
  "@/lib/portal/carnet-appareils": "export { menageAppareils } from './carnet-appareils';",
  "@/lib/portal/ticket-protege": "export const menageProtections = async () => { globalThis.__s.menageNumeros = true; };",
  "@/lib/auth/email": "export const sendNoticeEmail = async () => { globalThis.__s.mails++; return globalThis.__s.mailOk; };",
  "@/lib/notifications/notification-delivery": "export const sendAlertExtras = async () => {}; export const wantsAlertEmail = async () => true;",
  "@/lib/public-rate-limit": "export const enforcePublicSubmissionRateLimit = async () => ({ allowed: true });",
  "@/lib/sms/send": "export const isOrgSmsEnabled = async () => true; export const sendOrgSms = async (m) => { globalThis.__s.sms.push(m); return { ok: true }; };",
  "./org-dial": "export const getOrgDial = async () => ({ dialCode: '+225' });",
  "@/lib/db": `
const nom = (t) => t[Symbol.for("drizzle:Name")];
export const getDb = () => ({
  select: () => ({ from: (t) => {
    const q = Promise.resolve(nom(t) === "users" ? [{ email: "a@exemple.test" }] : [{ ...globalThis.__s.d }]);
    for (const m of ["where", "limit", "orderBy", "innerJoin"]) q[m] = () => q;
    return q;
  } }),
  update: () => ({ set: (v) => ({ where: () => {
    const perdue = globalThis.__s.perdue;
    if (!perdue) Object.assign(globalThis.__s.d, v, typeof v.attempts === "object" ? { attempts: globalThis.__s.d.attempts + 1 } : {});
    const q = Promise.resolve([]);
    q.returning = async () => (perdue ? [] : [{ id: "x" }]);
    return q;
  } }) }),
});`,
};
const root = process.cwd();
const route = build({
  entryPoints: [join(root, "src/app/api/internal/n8n/demandes/route.ts")], bundle: true, write: false, platform: "node", format: "cjs", external: ["drizzle-orm", "drizzle-orm/*"],
  plugins: [{ name: "s", setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "s" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "s" }, (a) => ({ loader: "js", resolveDir: root, contents: STUBS[a.path] }));
  } }],
}).then((o) => {
  const m = { exports: {} };
  new Function("require", "module", "exports", o.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return m.exports as typeof import("../../app/api/internal/n8n/demandes/route");
});
const ID = "11111111-2222-3333-4444-555555555555";
process.env.N8N_INTERNAL_TOKEN = "jeton-de-test";
const appel = (method: string, body?: object, jeton = "jeton-de-test") =>
  new Request("http://x/", { method, headers: { authorization: `Bearer ${jeton}` }, body: body && JSON.stringify(body) });
const poser = (d: Partial<Ligne> = {}, reste: object = {}) => {
  g.__s = { d: { ...demande({ createdAt: new Date(Date.now() - 5 * 60_000) }), id: ID, attempts: 0, router: { name: "Zone Marché", orgId: "o" }, ...d }, perdue: false, mails: 0, mailOk: true, sms: [], ...reste };
};

test("route : fermée sans jeton, et n8n ne reçoit que des identifiants", async () => {
  const { GET, POST } = await route;
  poser({ phone: "0700000000" });
  assert.equal((await GET(appel("GET", undefined, "faux"))).status, 401);
  assert.equal((await POST(appel("POST", { id: ID, etape: "alerte" }, "faux"))).status, 401);
  assert.deepEqual(await (await GET(appel("GET"))).json(), { etapes: [{ id: ID, etape: "alerte" }] });
  assert.equal((await POST(appel("POST", { id: ID, etape: "accepter" }))).status, 400);
  assert.equal(g.__s.mails, 0);
});

test("une étape rejouée ou prise par un autre n'envoie rien de plus", async () => {
  const { POST } = await route;
  poser();
  const faire = async () => (await (await POST(appel("POST", { id: ID, etape: "alerte" }))).json()).resultat;
  assert.deepEqual([await faire(), await faire(), g.__s.mails, g.__s.d.step], ["fait", "deja_fait", 1, 1]);
  poser({}, { perdue: true });
  assert.deepEqual([await faire(), g.__s.mails], ["deja_fait", 0]);
});

test("envoi en panne : trois essais, puis on arrête", async () => {
  const { POST } = await route;
  poser({}, { mailOk: false });
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await POST(appel("POST", { id: ID, etape: "alerte" }))).status);
  assert.deepEqual([codes, g.__s.mails], [[503, 503, 200, 200], 3]);
});

test("message au client : pas de code dedans, et le bon numéro", async () => {
  const { POST } = await route;
  poser({ status: "accepted", phone: "07 00 00 00 00" });
  assert.equal((await POST(appel("POST", { id: ID, etape: "client" }))).status, 200);
  assert.equal(g.__s.sms[0].to, "2250700000000");
  assert.match(g.__s.sms[0].content, /Zone Marché : votre ticket est retrouve/);
  await POST(appel("POST", { id: ID, etape: "client" }));
  assert.equal(g.__s.sms.length, 1);
});

test("rapprochement : preuve = rendu seul ; même modèle = proposé ; borne muette = repris", async () => {
  const { GET, POST } = await route;
  const faire = async () => (await POST(appel("POST", { id: ID, etape: "rapprocher" }))).status;
  const vierge = { matchedAt: null, step: 1 };
  poser(vierge, { telephone: { etat: "trouve", code: "1sab12", bloque: false, appareil: "Awa-s-iPhone" } });
  assert.deepEqual(await (await GET(appel("GET"))).json(), { etapes: [{ id: ID, etape: "rapprocher" }] });
  assert.equal(await faire(), 200);
  const d = () => g.__s.d as unknown as Record<string, unknown>;
  assert.deepEqual([d().status, d().code], ["accepted", "1sab12"]);

  poser(vierge, { telephone: { etat: "aucun", probable: "1sab12", appareil: "TECNO-POP-10" } });
  assert.equal(await faire(), 200);
  assert.deepEqual([d().status, d().code, d().suggestedCode, d().device], ["open", undefined, "1sab12", "TECNO-POP-10"]);

  // Il réclame un autre code que le sien : un humain regarde.
  poser({ ...vierge, typedCode: "autre99" } as never, { telephone: { etat: "trouve", code: "1sab12", bloque: false } });
  await faire();
  assert.equal(d().status, "open");

  poser(vierge, { telephone: { etat: "injoignable" } });
  assert.deepEqual([await faire(), d().matchedAt], [503, null]);
  assert.equal(etapeDue(demande({ step: 1, matchedAt: null, enLigne: false }), apres(5)), null);
  assert.equal(etapeDue(demande({ step: 3, matchedAt: null }), apres(90)), null);
});

test("ménage de nuit : demandé par n8n, sans identifiant", async () => {
  const { POST } = await route;
  poser();
  assert.equal((await POST(appel("POST", { etape: "menage" }, "faux"))).status, 401);
  assert.equal(g.__s.menage, undefined);
  assert.equal((await POST(appel("POST", { etape: "menage" }))).status, 200);
  assert.equal(g.__s.menage, true);
  assert.equal(g.__s.menageNumeros, true);
});

test("workflow n8n : seulement SafeLinkHub, sans secret ni donnée client", async () => {
  const texte = await readFile("docs/n8n/demandes-workflow.json", "utf8");
  const w = JSON.parse(texte) as { nodes: { parameters: { url?: string } }[]; settings: { saveDataSuccessExecution: string } };
  assert.deepEqual([...new Set(w.nodes.flatMap((n) => n.parameters.url ?? []))], ["http://slh-app:3000/api/internal/n8n/demandes"]);
  assert.equal(w.settings.saveDataSuccessExecution, "none");
  assert.doesNotMatch(texte, /Bearer [A-Za-z0-9]{8}|phone|typed_code|"code":/);
});
