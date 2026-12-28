import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyTicketRepair, closedComment, inspectBrokenOnLogin, missingSale, planTicketRepair, readSaleProfile, rosDuration, routerNow, salesReportSummary,
} from "./hotspot-accounting-repair";
import { dailySales } from "./mikhmon-sales";
import { parseExpiryComment } from "@/lib/vouchers/reconcile";

const HEAD = (price: string, duration: string, mode = "remc") => `:put (",${mode},${price},${duration},${price},,Enable,"); {`;
const BAD = HEAD("100", "4h") + ':if($cm="")do={; }}';
const profiles: Record<string, string>[] = [
  { ".id": "*1", name: "4H", "on-login": BAD },
  { ".id": "*2", name: "3J", "on-login": HEAD("500", "3d") + "}" },
  { ".id": "*3", name: "ADMIN" },
];
const now = routerNow({ date: "2026-12-28", time: "12:00:00" })!;
const ticket = (id: string, name: string, extra: Record<string, string> = {}) => ({ ".id": id, name, profile: "4H", comment: "vc-309-12.26.26-A", uptime: "0s", ...extra });

const users = [
  ticket("*10", "perime", { uptime: "5h" }),
  ticket("*11", "en-cours", { profile: "3J", uptime: "5h" }),
  ticket("*12", "peut-etre", { uptime: "10m" }),
  ticket("*13", "neuf"),
  // Compteur remis à zéro par une restauration : seule la sauvegarde le trahit.
  ticket("*14", "compteur-efface"),
  ticket("*15", "deja-date", { comment: "dec/30/2026 10:00:00" }),
  ticket("*16", "technicien", { profile: "ADMIN", uptime: "9w" }),
  ticket("*17", "cumule", { uptime: "5h", "limit-uptime": "10h" }),
  ticket("*18", "sans-lot", { comment: "client fidele", uptime: "9w" }),
  ticket("*19", "coupe", { uptime: "9w", disabled: "true" }),
];
const plan = () => planTicketRepair({
  now, users, profiles, cookieLivesMs: [rosDuration("52w1d")!, rosDuration("3d")!],
  sightings: [
    { at: now, active: [{ user: "peut-etre", uptime: "10m", "mac-address": "02:00:00:00:00:01" }], cookies: [] },
    { at: new Date(now.getTime() - rosDuration("1d")!), active: [], cookies: [{ user: "compteur-efface", "expires-in": "2d23h" }] },
  ],
});

test("seuls les tickets prouvés périmés sont coupés ; neufs, admins, durée cumulée et cas douteux jamais", () => {
  const p = plan();
  assert.deepEqual(p.tickets.map((t) => [t.name, t.state, t.online]), [
    ["perime", "expired", false], ["en-cours", "running", false], ["peut-etre", "uncertain", true], ["compteur-efface", "expired", false],
  ]);
  assert.deepEqual([p.total, p.unused, p.dated], [6, 1, 1]);
  // Cookie posé 1 h avant la sauvegarde d'hier, forfait 4 h.
  assert.equal(p.tickets[3].expiresAt.toISOString(), "2026-12-27T15:00:00.000Z");
});

test("un cookie de durée inconnue ne vieillit jamais la preuve", () => {
  const p = planTicketRepair({ now, users: [users[3]], profiles, cookieLivesMs: [1000], sightings: [{ at: new Date(+now - 300_000), active: [], cookies: [{ user: "neuf", "expires-in": "52w" }] }] });
  assert.equal(p.tickets[0].usedBy.getTime(), +now - 300_000);
  assert.equal(p.tickets[0].state, "uncertain");
});

test("preuve plus vieille que le lot : rejetée, le client garde sa durée entière", () => {
  const p = planTicketRepair({ now, users: [users[3]], profiles, cookieLivesMs: [rosDuration("52w1d")!], sightings: [{ at: now, active: [], cookies: [{ user: "neuf", "expires-in": "2d23h" }] }] });
  assert.deepEqual([p.tickets[0].state, p.tickets[0].usedBy.getTime()], ["uncertain", now.getTime()]);
});

test("ticket connecté à l'instant : laissé au script du routeur, sinon la vente serait double", () => {
  const p = planTicketRepair({ now, users: [users[3]], profiles, cookieLivesMs: [], sightings: [{ at: now, active: [{ user: "neuf", uptime: "5s" }], cookies: [] }] });
  assert.deepEqual([p.tickets.length, p.unused], [0, 1]);
});

test("compteur partagé entre appareils : divisé, sinon deux heures à deux en feraient quatre", () => {
  const shared = [{ ...profiles[0], "shared-users": "2" }];
  const p = planTicketRepair({ now, users: [users[0]], profiles: shared, cookieLivesMs: [], sightings: [] });
  assert.equal(p.tickets[0].state, "uncertain");
});

test("la vente reconstituée est lue par les rapports, au jour de la première connexion", () => {
  const sale = missingSale(plan().tickets[3]);
  assert.equal(sale.name, "dec/27/2026-|-11:00:00-|-compteur-efface-|-100-|--|--|-4h-|-4H-|-vc-309-12.26.26-A");
  assert.deepEqual([sale.owner, sale.source], ["dec2026", "dec/27/2026"]);
  assert.deepEqual(dailySales([sale.name], new Set()), [{ day: "2026-12-27", sales: 1, amount: 100, onlineSales: 0, onlineAmount: 0 }]);
});

test("le commentaire d'un ticket coupé n'est pas une date, sinon le balayage le supprimerait", () => {
  assert.equal(parseExpiryComment(closedComment(plan().tickets[0])), null);
});

test("prix ou durée douteux : forfait laissé à la main", () => {
  assert.equal(readSaleProfile(':put (",remc,fcfa,4h,100,,Enable,"); {'), null);
  assert.equal(readSaleProfile(HEAD("100", "")), null);
  assert.equal(rosDuration("4 heures"), null);
});

/** Routeur factice : garde ses tables en mémoire. */
function fakeRouter(onLogin: string) {
  const db: Record<string, Record<string, string>[]> = {
    "/system/script": [], "/ip/hotspot/user": users.map((u) => ({ ...u })),
    "/ip/hotspot/cookie": [{ ".id": "*A", user: "perime" }, { ".id": "*B", user: "en-cours" }],
    "/ip/hotspot/active": [{ ".id": "*C", user: "perime" }, { ".id": "*D", user: "peut-etre" }],
    "/ip/hotspot/user/profile": [{ ".id": "*1", name: "4H", "on-login": onLogin }],
  };
  return {
    db,
    async talk(words: string[]) {
      const args = Object.fromEntries(words.slice(1).filter((w) => w[0] === "=").map((w) => { const i = w.indexOf("=", 1); return [w.slice(1, i), w.slice(i + 1)]; }));
      if (words[0] === "/console/inspect") {
        const at = args.input.indexOf(":if($");
        return [{ highlight: [...args.input].map((_, i) => (i === at + 3 && at >= 0 ? "error" : "none")).join(",") }];
      }
      const [, menu, verb] = /^(.*)\/(\w+)$/.exec(words[0])!;
      const rows = db[menu];
      if (verb === "add") rows.push({ ".id": `*N${rows.length}`, ...args });
      if (verb === "remove") db[menu] = rows.filter((r) => r[".id"] !== args[".id"]);
      if (verb === "set") Object.assign(rows.find((r) => r[".id"] === args[".id"])!, args, args.disabled ? { disabled: "true" } : {});
      return verb === "print" ? db[menu].map((r) => ({ ...r })) : [];
    },
  };
}

test("appliquer deux fois : une seule vente par ticket, clients valides intacts, forfait réparé", async () => {
  const router = fakeRouter(BAD);
  const broken = await inspectBrokenOnLogin(router, router.db["/ip/hotspot/user/profile"]);
  assert.equal(broken[0].column, BAD.indexOf(":if($") + 4);
  assert.deepEqual(await applyTicketRepair(router, plan(), broken), { profiles: 1, sales: 4, closed: 2, dated: 2, skipped: 0, failed: [] });
  assert.deepEqual(router.db["/ip/hotspot/active"].map((r) => r.user), ["peut-etre"]);
  assert.deepEqual(router.db["/ip/hotspot/cookie"].map((r) => r.user), ["en-cours"]);
  assert.equal(router.db["/ip/hotspot/user"].length, users.length, "aucun compte supprimé");
  assert.deepEqual(await inspectBrokenOnLogin(router, router.db["/ip/hotspot/user/profile"]), []);

  assert.equal((await applyTicketRepair(fakeRouter(BAD), plan(), [], false)).sales, 0, "sans accord sur les ventes, aucune n'est inscrite");

  const again = await applyTicketRepair(router, plan(), []);
  assert.deepEqual(again, { profiles: 0, sales: 0, closed: 0, dated: 0, skipped: 4, failed: [] });
  assert.equal(router.db["/system/script"].length, 4);
});

test("affichage des ventes : le compte rendu dit la vraie cause", () => {
  assert.match(salesReportSummary({ refused: 5, total: 0, fixed: 0, failed: 0 }), /^5 forfait\(s\) n'inscrivent aucune vente/);
  assert.match(salesReportSummary({ refused: 0, total: 0, fixed: 0, failed: 0 }), /^Aucune vente/);
  assert.match(salesReportSummary({ refused: 0, total: 9, fixed: 4, failed: 1 }), /1 refusée/);
  assert.match(salesReportSummary({ refused: 0, total: 9, fixed: 4, failed: 0 }), /Rechargez/);
});
