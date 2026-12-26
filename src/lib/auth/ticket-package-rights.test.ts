import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

// Vraies actions serveur ; session et base remplacées. Tout ce qui parle à un
// routeur lève : aucun de ces tests ne peut toucher du matériel.
const root = process.cwd();
type Row = Record<string, unknown>;
const box = globalThis as typeof globalThis & {
  __rights: { session: unknown; sites: Row[]; packages: Row[]; routers?: Row[]; vouchers?: () => Row[]; writes: string[]; wheres: unknown[] };
};

const DB = `
import { sql } from "drizzle-orm";
const nom = (t) => t[Symbol.for("drizzle:Name")];
const lignes = (t) => nom(t) === "vouchers" ? (globalThis.__rights.vouchers?.() ?? []) : ({ site_members: globalThis.__rights.sites, packages: globalThis.__rights.packages, routers: globalThis.__rights.routers })[nom(t)] ?? [];
export function getDb() {
  const db = {
    select: () => ({ from: (t) => {
      const q = Promise.resolve(lignes(t));
      q.limit = () => q; q.orderBy = () => q;
      q.where = (w) => { globalThis.__rights.wheres.push([nom(t), w]); return q; };
      q.getSQL = () => sql.raw("(select)");
      return q;
    } }),
    insert: (t) => ({ values: async () => { globalThis.__rights.writes.push("insert " + nom(t)); } }),
    update: (t) => ({ set: () => ({ where: async () => { globalThis.__rights.writes.push("update " + nom(t)); } }) }),
    delete: (t) => ({ where: async () => { globalThis.__rights.writes.push("delete " + nom(t)); } }),
    transaction: async (f) => f(db),
  };
  return db;
}`;
const SESSION = `
import { can } from "@/lib/auth/roles";
const s = () => globalThis.__rights.session;
export const isSuperAdmin = (r) => r === "superadmin";
export const isAdminRole = (r) => r === "admin" || r === "superadmin";
export const getSession = async () => s();
export const requireAdminSession = async () => (s() && isAdminRole(s().role) ? s() : null);
export const requireCapability = async (c) => (s() && can(s().role, c) ? s() : null);`;

async function load<T>(file: string): Promise<T> {
  const out = await build({
    entryPoints: [join(root, file)],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    external: ["drizzle-orm", "drizzle-orm/*"],
    plugins: [
      {
        name: "frontieres",
        setup(b) {
          b.onResolve(
            { filter: /^(next\/cache|@\/lib\/(db|auth\/session|mikrotik\/router-sync|captive-templates\/actions))$/ },
            (a) => ({ path: a.path, namespace: "stub" }),
          );
          b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({
            loader: "js",
            resolveDir: root,
            contents:
              a.path === "next/cache"
                ? "export const revalidatePath = () => {};"
                : a.path === "@/lib/db"
                  ? DB
                  : a.path.endsWith("/session")
                    ? SESSION
                    : 'const non = () => { throw Error("routeur interdit en test"); }; export { non as connectToRouter, non as installTemplateOnRouter };',
          }));
        },
      },
    ],
  });
  const m = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return m.exports as T;
}
const tickets = load<typeof import("../vouchers/actions")>("src/lib/vouchers/actions.ts");
const forfaits = load<typeof import("../packages/actions")>("src/lib/packages/actions.ts");
const roaming = load<typeof import("../roaming/actions")>("src/lib/roaming/actions.ts");

function as(role: string | null, opts: { sites?: string[]; packages?: Row[] } = {}) {
  box.__rights = {
    session: role && { userId: "u", orgId: "o", role },
    sites: (opts.sites ?? []).map((siteId) => ({ siteId })),
    packages: opts.packages ?? [],
    writes: [],
    wheres: [],
  };
}
const form = (v: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};
const erreur = (r: unknown) => (r as { error?: string }).error ?? "";
const FORFAIT = { name: "1 jour", durationValue: "1", durationUnit: "Days", price: "500" };

test("tickets : admin, éditeur et agent de vente passent ; lecteur et anonyme non", async () => {
  const t = await tickets;
  const r = await roaming;
  const appels = [
    () => t.generateVouchers(undefined, form()),
    () => t.importCsvTickets(undefined, form()),
    () => t.importMikhmonTickets(undefined, form()),
    () => t.archiveVouchers([]),
    () => t.restoreVouchers([]),
    () => r.generateRoamingVouchers(undefined, form()),
  ];
  for (const role of ["admin", "editor", "sales_agent", "viewer", null]) {
    for (const appel of appels) {
      as(role);
      const refuse = /^Votre rôle/.test(erreur(await appel()));
      assert.equal(refuse, role === "viewer" || role === null, `${role} / ${appel}`);
      assert.deepEqual(box.__rights.writes, []);
    }
  }
});

test("suppression définitive : administrateur seulement", async () => {
  const t = await tickets;
  for (const role of ["editor", "sales_agent", "viewer", null]) {
    as(role);
    assert.match(erreur(await t.deleteVouchers(["x"], "platform")), /Seul un administrateur/);
    assert.match(erreur(await t.emptyVoucherTrash("platform")), /Seul un administrateur/);
    assert.deepEqual(box.__rights.wheres, []);
  }
  as("admin");
  assert.equal(erreur(await t.deleteVouchers([], "platform")), "Aucun ticket.");
});

test("forfaits : admin et éditeur créent ; agent de vente et lecteur non", async () => {
  const f = await forfaits;
  for (const role of ["admin", "editor"]) {
    as(role);
    assert.deepEqual(await f.createPackage(undefined, form(FORFAIT)), { success: true });
    assert.deepEqual(box.__rights.writes, ["insert packages"]);
  }
  for (const role of ["sales_agent", "viewer", null]) {
    as(role);
    assert.match(erreur(await f.createPackage(undefined, form(FORFAIT))), /^Votre rôle/);
    assert.match(erreur(await f.updatePackagePrice(undefined, form())), /^Votre rôle/);
    assert.match(erreur(await f.updatePackageDataCap(undefined, form())), /^Votre rôle/);
    assert.deepEqual(box.__rights.writes, []);
  }
});

test("membre limité à un site : ni forfait global, ni roaming", async () => {
  const f = await forfaits;
  const global = [{ id: "p", orgId: "o", routerId: null, active: true, priceCents: 500 }];
  as("editor", { sites: ["s1"], packages: global });
  assert.match(erreur(await f.createPackage(undefined, form(FORFAIT))), /routeur de vos sites/);
  assert.match(erreur(await f.updatePackagePrice(undefined, form({ packageId: "p", priceCents: "900" }))), /dépasse les sites/);
  assert.match(erreur(await f.updatePackageDataCap(undefined, form({ packageId: "p" }))), /dépasse les sites/);
  await f.togglePackageStatus("p");
  assert.match(erreur(await (await roaming).generateRoamingVouchers(undefined, form())), /plusieurs sites/);
  assert.deepEqual(box.__rights.writes, []);
});

test("membre limité à un site : routeurs et tickets filtrés par ce site", async () => {
  const t = await tickets;
  const sql = (table: string) =>
    box.__rights.wheres
      .filter((w) => (w as [string, SQL])[0] === table)
      .map((w) => new PgDialect().sqlToQuery((w as [string, SQL])[1]).sql)
      .join("\n");
  const pkg = [{ id: "p", name: "1 jour", active: true, durationValue: 1, durationUnit: "Days", priceCents: 500 }];
  const lot = form({ packageId: "p", routerIds: "r", quantity: "1" });

  as("sales_agent", { sites: ["s1"], packages: pkg });
  assert.equal(erreur(await t.generateVouchers(undefined, lot)), "Routeur introuvable.");
  assert.match(sql("routers"), /"site_id" in/);
  as("sales_agent", { sites: ["s1"] });
  await t.importMikhmonTickets(undefined, form({ routerIds: "r" }));
  assert.match(sql("routers"), /"site_id" in/);
  for (const appel of [() => t.archiveVouchers(["v"]), () => t.restoreVouchers(["v"]), () => t.archiveImportedVouchers()]) {
    as("sales_agent", { sites: ["s1"] });
    await appel();
    assert.match(sql("vouchers"), /"router_id" in/);
    as("sales_agent");
    await appel();
    assert.doesNotMatch(sql("vouchers"), /"router_id" in/);
  }
});

test("import CSV : un ticket archivé d'un autre site ou d'une autre organisation n'est pas réactivé", async () => {
  const t = await tickets;
  const importer = (sites: string[], horsPerimetre: boolean) => {
    as("sales_agent", { sites });
    box.__rights.routers = [{ id: "r" }];
    const archive = { id: "v", username: "abc123", deletedAt: new Date(), useCase: "Imported CSV" };
    let lecture = 0;
    // 1re lecture : le code existe quelque part ; 2e : est-il dans le périmètre ?
    box.__rights.vouchers = () => (++lecture === 1 ? [archive] : horsPerimetre ? [] : [archive]);
    const f = form({ routerId: "r" });
    f.set("voucherCsv", new File(["Username,Password,Profile,Time Limit,Data Limit,Comment\nabc123,abc123,1 JOUR,,,vc-1\n"], "t.csv"));
    return t.importCsvTickets(undefined, f) as Promise<{ restored?: number; inTrash?: number; error?: string }>;
  };
  const refuse = await importer(["s1"], true);
  assert.equal(refuse.error, undefined);
  assert.deepEqual([refuse.restored, refuse.inTrash], [0, 1]);
  assert.deepEqual(box.__rights.writes, []);
  const dernier = box.__rights.wheres.filter((w) => (w as [string, SQL])[0] === "vouchers").at(-1) as [string, SQL];
  const { sql } = new PgDialect().sqlToQuery(dernier[1]);
  assert.match(sql, /"org_id" =/);
  assert.match(sql, /"router_id" in/);

  const accepte = await importer(["s1"], false);
  assert.equal(accepte.restored, 1);
  assert.match(box.__rights.writes.join(), /update vouchers/);
});

test("page Tickets : actifs et corbeille passent tous deux par le périmètre", async () => {
  const page = await readFile(join(root, "src/app/admin/vouchers/page.tsx"), "utf8");
  assert.match(page, /ticketScope = session \? await scopeVouchersClause\(session\)/);
  assert.equal(page.match(/\.from\(vouchers\)/g)?.length, 2);
  assert.equal(page.match(/eq\(vouchers\.orgId, session\.orgId\), ticketScope,/g)?.length, 2);
});

test("Ventes, Roaming et Supervision passent par le périmètre par site", async () => {
  const lire = (p: string) => readFile(join(root, p), "utf8");
  const ventes = await lire("src/app/admin/sales/page.tsx");
  assert.match(ventes, /scope = session \? await scopeRoutersClause\(session\)/);
  // Chaque lecture d'argent de la page reçoit le périmètre, comparaison comprise.
  const appels = ventes.match(/get(PaidSales|BuyerConversion|SalesZones)\(session\.orgId.*\),/g) ?? [];
  assert.equal(appels.length, 4);
  for (const appel of appels) assert.match(appel, /, scope\),$/);

  const source = await lire("src/lib/sales/paid-orders.ts");
  // La clause porte sur `routers` : sans la jointure, la requête échouerait.
  for (const fn of ["getPaidSales", "getBuyerConversion"]) {
    const corps = source.slice(source.indexOf(`function ${fn}`)).split("\n}\n")[0];
    assert.match(corps, /leftJoin\(routers, eq\(portalOrders\.routerId, routers\.id\)\)[\s\S]*\.where\(and\(.*scope\)\)/);
  }

  assert.match(await lire("src/app/admin/usage-analytics/page.tsx"), /await scopeVouchersClause\(session\)/);
  const roaming = await lire("src/app/admin/roaming/page.tsx");
  assert.match(roaming, /await scopeVouchersClause\(session\)/);
  assert.match(roaming, /roamingDeviceBindings\.orgId, session\.orgId\), await scopeRoutersClause\(session\)/);
});

test("Transactions, tableau de bord et espace WiFi : ventes des sites, sans dépenses ni solde flottant", async () => {
  const lire = (p: string) => readFile(join(root, p), "utf8");
  const transactions = await lire("src/app/admin/transactions/page.tsx");
  assert.equal(transactions.match(/salesOnly \? \[\] : getDb\(\)/g)?.length, 2);
  assert.match(transactions, /getPaidSales\(session\.orgId, \{[^}]*\}, scope\)/);
  for (const p of ["src/lib/dashboard/queries.ts", "src/lib/dashboard/monthly.ts"]) {
    const source = await lire(p);
    assert.match(source, /getPaidSales\(orgId, .*, routerScope\)/);
    assert.match(source, /routerScope \? \[\] : db\s+\.select\(\{ amountCents: expenses\.amountCents/);
  }
  assert.match(await lire("src/app/admin/wifi/page.tsx"), /await scopeVouchersClause\(session\), gte\(/);
});
