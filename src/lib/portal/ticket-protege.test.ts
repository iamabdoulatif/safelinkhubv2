import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { lireDemande } from "./ticket-perdu";

// Vraies fonctions ; base, SMS, compteurs et MikroTik remplacés.
type Row = Record<string, unknown>;
type Etat = { menus: Record<string, Row[]>; envoyes: string[][]; protections: Row[]; fiches: Row[]; sms: { to: string; content: string }[]; smsOn: boolean; compteurs: Record<string, number>; plafonds: Record<string, number> };
const g = globalThis as typeof globalThis & { __p: Etat };
process.env.AUTH_SECRET = "secret-de-test";
const STUBS: Record<string, string> = {
  "@/lib/public-rate-limit": `export const enforcePublicSubmissionRateLimit = async (b, k) => { const p = globalThis.__p, c = b + "|" + k; p.compteurs[c] = (p.compteurs[c] ?? 0) + 1; return { allowed: p.compteurs[c] <= (p.plafonds[b] ?? 99) }; };`,
  "@/lib/sms/send": "export const isOrgSmsEnabled = async () => globalThis.__p.smsOn; export const sendOrgSms = async (m) => { globalThis.__p.sms.push(m); return { ok: true }; };",
  "@/lib/auth/session": "export const isSuperAdmin = () => false;",
  "@/lib/mikrotik/router-sync": `
export const connectToRouter = async () => ({ close() {}, async talkBatch(l) { return Promise.all(l.map(async (m) => ({ status: "fulfilled", value: await this.talk(m) }))); }, async talk([cmd, ...mots]) {
  const p = globalThis.__p;
  p.envoyes.push([cmd, ...mots]);
  if (!cmd.endsWith("/print")) return [];
  const f = mots.filter((m) => /^\\?[a-z-]+=/.test(m)).map((m) => m.slice(1).split(/=(.*)/));
  return (p.menus[cmd.slice(0, -6)] ?? []).filter((l) => f.every(([k, v]) => l[k] === v));
} });`,
  "@/lib/db": `
import { PgDialect } from "drizzle-orm/pg-core";
const nom = (t) => t[Symbol.for("drizzle:Name")];
const p = () => globalThis.__p;
const params = (w) => new PgDialect().sqlToQuery(w).params;
const suite = (v) => { const q = Promise.resolve(v); for (const m of ["limit", "orderBy", "innerJoin"]) q[m] = () => q; q.where = (w) => {
  const x = params(w);
  return suite(v.filter((l) => (l.phone === undefined || x.includes(l.phone)) && (l.mac === undefined || x.includes(l.mac) || x.includes(l.code))));
}; return q; };
export const getDb = () => ({
  select: () => ({ from: (t) => suite(nom(t) === "ticket_protections" ? p().protections : nom(t) === "ticket_devices" ? p().fiches : []) }),
  insert: () => ({ values: (v) => ({ onConflictDoUpdate: () => ({ returning: async () => {
    const deja = p().protections.find((l) => l.routerId === v.routerId && l.code === v.code);
    if (deja && deja.phone !== v.phone) return [];
    if (deja) Object.assign(deja, v); else p().protections.unshift({ zone: "Zone Marché", ...v });
    return [{ code: v.code }];
  } }) }) }),
  update: () => ({ set: (v) => ({ where: async (w) => { const x = params(w); for (const l of p().protections) if (x.includes(l.phone)) Object.assign(l, v); } }) }),
});`,
};
const root = process.cwd();
const mod = build({
  entryPoints: [join(root, "src/lib/portal/ticket-protege.ts")], bundle: true, write: false, platform: "node", format: "cjs", external: ["drizzle-orm", "drizzle-orm/*"],
  plugins: [{ name: "s", setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "s" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "s" }, (a) => ({ loader: "js", resolveDir: root, contents: STUBS[a.path] }));
  } }],
}).then((o) => {
  const m = { exports: {} };
  new Function("require", "module", "exports", o.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return m.exports as typeof import("./ticket-protege");
});

const MOI = "DA:11:22:33:44:55", AUTRE = "00:11:22:33:44:66", TEL = "2250700112233";
const zone = { id: "r", orgId: "o", name: "Zone Marché" } as never;
const poser = (menus: Record<string, Row[]> = {}, reste: Partial<Etat> = {}) => {
  const [date, time] = new Date().toISOString().slice(0, 19).split("T");
  g.__p = { envoyes: [], protections: [], fiches: [], sms: [], smsOn: false, compteurs: {}, plafonds: { portal_secret: 5, portal_liberer: 2 }, ...reste,
    menus: { "/system/clock": [{ date, time }], "/ip/hotspot/host": [{ "mac-address": MOI }], "/ip/hotspot/user": [{ ".id": "*1", name: "1sab12", comment: "vc-1" }], ...menus } };
};
const demande = { mac: MOI, code: "1SAB12", phone: TEL, secret: "7391" };

test("protéger puis retrouver depuis un autre téléphone, sans un seul SMS", async () => {
  const { protegerTicket, retrouverTicketProtege } = await mod;
  poser();
  const r = await protegerTicket(zone, demande);
  assert.deepEqual([r.ok, r.code], [true, "1sab12"]);
  const [ligne] = g.__p.protections;
  assert.equal(ligne.phone, TEL);
  assert.doesNotMatch(JSON.stringify(ligne), /7391/);

  // Nouveau téléphone ; l'ancien retient encore le ticket.
  g.__p.menus["/ip/hotspot/host"] = [{ "mac-address": AUTRE }];
  g.__p.menus["/ip/hotspot/user"] = [{ ".id": "*1", name: "1sab12", comment: "vc-1", "mac-address": MOI }];
  const t = await retrouverTicketProtege(zone, { mac: AUTRE, phone: TEL, secret: "7391" });
  assert.deepEqual([t.ok, t.code], [true, "1sab12"]);
  assert.ok(g.__p.envoyes.some((m) => m.join(" ") === "/ip/hotspot/user/set =.id=*1 =mac-address=00:00:00:00:00:00"));
  assert.deepEqual(g.__p.sms, []);
});

test("on ne protège pas le ticket d'un autre", async () => {
  const { protegerTicket } = await mod;
  poser({ "/ip/hotspot/host": [{ "mac-address": MOI }, { "mac-address": AUTRE, "idle-time": "2s" }] }, { fiches: [{ code: "1sab12", mac: AUTRE, name: null, lastSeenAt: new Date() }] });
  assert.equal((await protegerTicket(zone, demande)).ok, false);
  assert.deepEqual(g.__p.protections, []);
  // Déjà lié à un autre numéro : il le reste.
  poser({}, { protections: [{ routerId: "r", code: "1sab12", phone: "2250799999999" }] });
  assert.match((await protegerTicket(zone, demande)).texte, /déjà protégé/);
  // Téléphone absent du Wi-Fi, ticket inconnu.
  poser({ "/ip/hotspot/host": [] });
  assert.equal((await protegerTicket(zone, demande)).ok, false);
  poser({ "/ip/hotspot/user": [] });
  assert.equal((await protegerTicket(zone, demande)).ok, false);
});

test("code secret : ni évident, ni devinable en série", async () => {
  const { protegerTicket, retrouverTicketProtege, secretRefuse } = await mod;
  for (const s of ["0000", "1234", "4321", "2233", "12", "abcd", ""]) assert.ok(secretRefuse(s, TEL), s);
  assert.equal(secretRefuse("7391", TEL), null);
  poser();
  await protegerTicket(zone, demande);
  for (let i = 0; i < 5; i++) assert.equal((await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, secret: `80${i}1` })).ok, false);
  // Sixième essai du jour : même le bon code est refusé.
  assert.match((await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, secret: "7391" })).texte, /Trop d'essais/);
});

test("code secret oublié : un SMS là où ils sont activés, à usage unique", async () => {
  const { envoyerCodeSms, protegerTicket, retrouverTicketProtege } = await mod;
  poser();
  await protegerTicket(zone, demande);
  assert.equal((await envoyerCodeSms(zone, TEL)).ok, false);
  g.__p.smsOn = true;
  assert.equal((await envoyerCodeSms(zone, TEL)).attenteSms, true);
  const { to, content } = g.__p.sms[0];
  assert.equal(to, TEL);
  assert.doesNotMatch(content, /1sab12/);
  const codeSms = content.slice(0, 6);
  assert.equal((await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, codeSms: codeSms === "000000" ? "111111" : "000000" })).ok, false);
  assert.equal((await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, codeSms })).code, "1sab12");
  assert.equal((await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, codeSms })).ok, false);
  // Numéro inconnu : même réponse, aucun SMS dépensé.
  const inconnu = await envoyerCodeSms(zone, "2250100000000");
  assert.equal(inconnu.attenteSms, true);
  assert.equal(g.__p.sms.length, 1);
});

test("deux amis ne se passent pas un ticket protégé toute la journée", async () => {
  const { protegerTicket, retrouverTicketProtege } = await mod;
  poser();
  await protegerTicket(zone, demande);
  g.__p.menus["/ip/hotspot/user"] = [{ ".id": "*1", name: "1sab12", comment: "vc-1", "mac-address": AUTRE }];
  const essai = async () => (await retrouverTicketProtege(zone, { mac: MOI, phone: TEL, secret: "7391" })).ok;
  assert.deepEqual([await essai(), await essai(), await essai()], [true, true, false]);
});

test("ticket d'une autre zone : nommée seulement avec le bon code secret", async () => {
  const { protegerTicket, retrouverTicketProtege } = await mod;
  poser();
  await protegerTicket(zone, demande);
  const ailleurs = { id: "r2", orgId: "o", name: "Zone Gare" } as never;
  assert.match((await retrouverTicketProtege(ailleurs, { mac: MOI, phone: TEL, secret: "7391" })).texte, /Zone Marché/);
  assert.doesNotMatch((await retrouverTicketProtege(ailleurs, { mac: MOI, phone: TEL, secret: "8052" })).texte, /Zone Marché/);
});

test("dit ou écrit : « protéger mon ticket » ouvre le bon formulaire", async () => {
  assert.equal(lireDemande("je veux protéger mon ticket"), "proteger");
  assert.equal(lireDemande("comment sécuriser mon code"), "proteger");
  // Ni code secret ni numéro ne partent au modèle : la route ne l'appelle pas.
  assert.doesNotMatch(await readFile("src/app/api/portal/[slug]/noura/proteger/route.ts", "utf8"), /mistral|console\./i);
});
