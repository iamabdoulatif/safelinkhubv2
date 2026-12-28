import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { phrasesEn } from "../i18n/phrases/en";
import { createTr } from "../i18n/phrases/translate";

// Vraie action de vente ; session, base et routeur remplacés.
const root = process.cwd();
type Row = Record<string, unknown>;
type Box = {
  role: string;
  rows: Record<string, Row[]>;
  wheres: [string, SQL][];
  inserts: [string, Row[]][];
  sent: string[][];
  router: "ok" | "injoignable" | "refus" | "profil" | "code pris";
  dbDown?: boolean;
};
const g = globalThis as typeof globalThis & { __sale: Box };

const STUBS: Record<string, string> = {
  "next/cache": "export const revalidatePath = () => {};",
  "@/lib/auth/session": `
import { can } from "@/lib/auth/roles";
const s = () => ({ userId: "u", orgId: "o", role: globalThis.__sale.role });
export const isSuperAdmin = (r) => r === "superadmin";
export const getSession = async () => s();
export const requireCapability = async (c) => (can(s().role, c) ? s() : null);`,
  "@/lib/db": `
const b = () => globalThis.__sale;
const nom = (t) => t[Symbol.for("drizzle:Name")];
export function getDb() {
  return {
    select: () => ({ from: (t) => {
      const q = Promise.resolve(b().rows[nom(t)] ?? []);
      q.limit = () => q; q.orderBy = () => q;
      q.where = (w) => { b().wheres.push([nom(t), w]); return q; };
      return q;
    } }),
    // Écrire hors transaction ferait échouer le test : insert n'existe que dans tx.
    transaction: async (f) => {
      const faits = [];
      await f({ insert: (t) => ({ values: async (v) => { faits.push([nom(t), [v].flat()]); } }) });
      if (b().dbDown) throw Error("base coupée");
      b().inserts.push(...faits);
    },
  };
}`,
  "@/lib/mikrotik/router-sync": `
export async function connectToRouter() {
  const b = globalThis.__sale;
  if (b.router === "injoignable") throw Error("timeout");
  return {
    close() {},
    async talk(words) {
      b.sent.push(words);
      if (b.router === "profil") { if (words[0].startsWith("/ip/hotspot/user/profile/")) throw Error("coupure"); }
      if (b.router === "refus" && words[0] === "/ip/hotspot/user/add") throw Error("input does not match any value of profile");
      if (words[0] === "/ip/hotspot/user/print") return b.router === "code pris" ? [{ ".id": "*1" }] : [];
      return words[0].endsWith("/print") ? [{ ".id": "*1" }] : [];
    },
  };
}`,
};

const action = build({
  entryPoints: [join(root, "src/lib/agents/actions.ts")],
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  external: ["drizzle-orm", "drizzle-orm/*", "bcryptjs"],
  plugins: [
    {
      name: "frontieres",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ loader: "js", resolveDir: root, contents: STUBS[a.path] }));
      },
    },
  ],
}).then((out) => {
  const m = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return (m.exports as typeof import("./actions")).sellPackageAsAgent;
});

async function vendre(opts: Partial<Omit<Box, "rows">> & { rows?: Record<string, Row[]>; form?: Record<string, string> } = {}) {
  const { form, rows, ...box } = opts;
  g.__sale = {
    role: "admin",
    wheres: [],
    inserts: [],
    sent: [],
    router: "ok",
    ...box,
    rows: {
      users: [{ id: "a", name: "Aïcha", orgId: "o", role: "agent" }],
      packages: [{ id: "p", routerId: "r", name: "1 jour", active: true, durationValue: 1, durationUnit: "Days", priceCents: 500, dataCapMb: null }],
      routers: [{ id: "r", name: "Marché", orgId: "o", devicesPerProfile: null }],
      ...rows,
    },
  };
  const f = new FormData();
  for (const [k, v] of Object.entries({ agentId: "a", packageId: "p", routerId: "r", ...form })) f.set(k, v);
  return (await (await action)(undefined, f)) as { error?: string; success?: boolean; voucherCode?: string; zoneName?: string };
}
const ajouts = () => g.__sale.sent.filter((w) => w[0] === "/ip/hotspot/user/add");

test("vente réussie : le code vendu est celui du routeur, puis ticket, zone et caisse ensemble", async () => {
  const r = await vendre();
  assert.equal(r.error, undefined);
  assert.equal(r.zoneName, "Marché");
  const [add] = ajouts();
  assert.equal(ajouts().length, 1);
  assert.ok(add.includes(`=name=${r.voucherCode}`) && add.includes(`=password=${r.voucherCode}`));
  assert.ok(add.includes("=profile=01-JOUR"));
  // Sans « vc- », le ticket n'expirerait jamais.
  assert.ok(add.some((w) => /^=comment=vc-\d{3}-/.test(w)));

  const ecrit = Object.fromEntries(g.__sale.inserts);
  assert.deepEqual(Object.keys(ecrit), ["vouchers", "voucher_routers", "float_transactions"]);
  const [v] = ecrit.vouchers;
  assert.deepEqual([v.username, v.agentId, v.routerId, v.useCase], [r.voucherCode, "a", "r", "Agent / POS"]);
  assert.deepEqual([ecrit.voucher_routers[0].voucherId, ecrit.voucher_routers[0].routerId], [v.id, "r"]);
  const [f] = ecrit.float_transactions;
  assert.deepEqual([f.type, f.amountCents, f.createdBy], ["deposit", 500, "u"]);
});

test("routeur injoignable ou en échec : ni ticket, ni encaissement, message clair", async () => {
  const en = createTr(phrasesEn, "en");
  for (const router of ["injoignable", "refus", "profil", "code pris"] as const) {
    const r = await vendre({ router });
    assert.equal(r.success, undefined, router);
    assert.match(r.error ?? "", /Aucune vente n'est enregistrée\. N'encaissez pas/, router);
    assert.match(en(r.error), /No sale is recorded\. Do not take the money/, router);
    assert.deepEqual(g.__sale.inserts, [], router);
  }
  assert.match((await vendre({ router: "injoignable" })).error ?? "", /« Marché ».*hors ligne/);
});

test("base coupée après le routeur : aucun code n'est donné", async () => {
  const r = await vendre({ dbDown: true });
  assert.match(r.error ?? "", /N'encaissez pas/);
  assert.equal(r.voucherCode, undefined);
});

test("la vente respecte la zone, le forfait et les sites du membre", async () => {
  assert.match((await vendre({ form: { routerId: "" } })).error ?? "", /Choisissez la zone/);
  assert.match((await vendre({ form: { routerId: "autre" } })).error ?? "", /pas proposé sur cette zone/);
  assert.match((await vendre({ role: "viewer" })).error ?? "", /^Votre rôle/);

  const r = await vendre({ role: "sales_agent", rows: { site_members: [{ siteId: "s1" }], routers: [] } });
  assert.equal(r.error, "Routeur introuvable.");
  const [, where] = g.__sale.wheres.find(([t]) => t === "routers")!;
  assert.match(new PgDialect().sqlToQuery(where).sql, /"site_id" in/);
  assert.deepEqual([g.__sale.sent, g.__sale.inserts], [[], []]);
});
