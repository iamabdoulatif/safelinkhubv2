import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { join } from "node:path";
import { missingPlans, parseHotspotProfilePlan, type ImportedHotspotPlan } from "./hotspot-profile-import";

const put = (champs: string) => `:put (",${champs},"); {:local comment [ /ip hotspot user get ...`;
const lu = (champs: string) => {
  const p = parseHotspotProfilePlan("X", put(champs));
  return p && [p.priceCents, p.durationValue, p.durationUnit];
};

test("le prix MikHmon se lit avec ou sans unité", () => {
  assert.deepEqual(lu("remc,200F,12h,200F,,Disable"), [200, 12, "Hours"]);
  assert.deepEqual(lu("remc,2500F,30d,2500F,,Disable"), [2500, 1, "Months"]);
  assert.deepEqual(lu("remc,1 000 FCFA,7d,1000,,Enable"), [1000, 1, "Weeks"]);
  assert.deepEqual(lu("remc,500,4d,500,,Disable"), [500, 4, "Days"]);
  assert.deepEqual(lu("ntfc,100,3m,100,,Disable"), [100, 3, "Minutes"]);
  // « fcfa » tapé dans la case du prix : le prix de vente fait foi.
  assert.deepEqual(lu("remc,fcfa,1d,100F,,Disable"), [100, 1, "Days"]);
});

test("un profil sans prix, à 0 ou sans script n'est pas à vendre", () => {
  assert.equal(lu("remc,0,360d,0,,Disable"), null);
  assert.equal(lu("remc,gratuit,1d,,,Disable"), null);
  assert.equal(parseHotspotProfilePlan("default", ""), null);
});

const f = (name: string, priceCents: number, durationValue: number, durationUnit = "Days"): ImportedHotspotPlan => ({ name, priceCents, durationValue, durationUnit });
const noms = (p: ImportedHotspotPlan[]) => p.map((x) => x.name);

test("seuls les forfaits inconnus sont ajoutés, sans double", () => {
  const routeur = [f("05-MINUTES", 100, 5, "Minutes"), f("04-JOURS-500F", 500, 4), f("04-JOURS", 450, 4), f("01-JOURS", 300, 1), f("UN JOUR", 300, 1)];
  assert.deepEqual(noms(missingPlans(routeur, [f("05-MINUTES", 100, 5, "Minutes")])), ["04-JOURS-500F", "04-JOURS", "01-JOURS"]);
  // « 04-JOURS » a été créé par une vente de « 04-JOURS-500F » : pas un forfait de plus.
  assert.deepEqual(noms(missingPlans(routeur, [f("04-JOURS-500F", 600, 4)], ["01-JOURS"])), ["05-MINUTES", "UN JOUR"]);
});

// ── Import complet, base et routeur remplacés ────────────────────────────────
const root = process.cwd();
type Etat = { seen: string[] | null; known: ImportedHotspotPlan[]; ajoutes: { name: string; routerId: string }[] };
const g = globalThis as typeof globalThis & { __plans: Etat };
const DB = `
const nom = (t) => t[Symbol.for("drizzle:Name")];
const e = () => globalThis.__plans;
export const getDb = () => ({ transaction: (fn) => fn({
  select: () => ({ from: (t) => ({ where: () => {
    const q = Promise.resolve(nom(t) === "routers" ? [{ seen: e().seen }] : e().known);
    q.for = () => q;
    return q;
  } }) }),
  insert: () => ({ values: async (v) => { e().ajoutes.push(...v); } }),
  update: () => ({ set: (v) => ({ where: async () => { e().seen = v.hotspotPlansSeen; } }) }),
}) });`;
const module_ = build({
  entryPoints: [join(root, "src/lib/mikrotik/hotspot-profile-import.ts")],
  bundle: true, write: false, platform: "node", format: "cjs", external: ["drizzle-orm", "drizzle-orm/*"],
  plugins: [{ name: "db", setup(b) {
    b.onResolve({ filter: /^@\/lib\/db$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ loader: "js", contents: DB }));
  } }],
}).then((out) => {
  const m = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return m.exports as typeof import("./hotspot-profile-import");
});

async function importer(seen: string[] | null, known: ImportedHotspotPlan[], force = false) {
  g.__plans = { seen, known, ajoutes: [] };
  const client = { talk: async () => [
    { name: "default" },
    { name: "05-MINUTES", "on-login": put("remc,100,5m,100,,Enable") },
    { name: "01-JOUR-300F", "on-login": put("remc,300F,1d,300F,,Disable") },
    { name: "ROAM-ABC-01-JOUR", "on-login": put("remc,700,1d,700,,Enable") },
    { name: "01-ans", "on-login": put("remc,0,360d,0,,Disable") },
  ] };
  await (await module_).importRouterHotspotPlans(client as never, "r", "o", 1000, { force });
  return g.__plans.ajoutes.map((p) => p.name);
}
const MIN5 = [f("05-MINUTES", 100, 5, "Minutes")];

test("nouveau routeur : les forfaits MikHmon rejoignent ceux de l'auto-setup", async () => {
  assert.deepEqual(await importer([], MIN5), ["01-JOUR-300F"]);
  assert.equal(g.__plans.ajoutes[0].routerId, "r");
  assert.deepEqual(g.__plans.seen, ["05-MINUTES", "01-JOUR-300F"]);
  // Retiré ensuite de la plateforme : il ne revient pas tout seul, sauf à la demande.
  assert.deepEqual(await importer(["05-MINUTES", "01-JOUR-300F"], MIN5), []);
  assert.deepEqual(await importer(["05-MINUTES", "01-JOUR-300F"], MIN5, true), ["01-JOUR-300F"]);
});

test("routeur déjà en service : rien n'est mis en vente sans demande", async () => {
  assert.deepEqual(await importer(null, MIN5), []);
  assert.equal(g.__plans.seen, null);
  assert.deepEqual(await importer(null, MIN5, true), ["01-JOUR-300F"]);
  assert.deepEqual(await importer(null, []), ["05-MINUTES", "01-JOUR-300F"]);
});
