import assert from "node:assert/strict";
import test from "node:test";
import { adminFr } from "@/lib/i18n/admin/fr";
import { colonnes, periodePrecedente, vueVentes } from "./grille";
import type { PaidSale, SalesZone } from "./paid-orders";

const at = (m: number, d: number, h = 10) => new Date(2026, m - 1, d, h);
const fin = (m: number, d: number) => new Date(2026, m - 1, d, 23, 59, 59, 999);
const decembre = { from: at(12, 1, 0), to: fin(12, 11) };

const vente = (d: number, h: number, routerId: string, prix: number, gateway = "SasPay"): PaidSale => ({
  id: `${d}-${h}`, username: "12345", phone: "2250700000000", paymentReference: null, gateway,
  packageName: "05-JOURS", priceCents: prix, commissionCents: 0, status: "fulfilled",
  createdAt: at(12, d, h), routerId, routerName: routerId, customerName: null, customerEmail: null,
});
const zone = (id: string, lastSale: Date | null, status = "online"): SalesZone => ({ id, name: id, status, lastSale });

const vue = (o: Partial<Parameters<typeof vueVentes>[0]> = {}) =>
  vueVentes({
    sales: [vente(10, 23, "KANI", 500), vente(4, 0, "KANI", 3000), vente(1, 0, "PK18", 500)],
    zones: [zone("KANI", at(12, 10)), zone("PK18", at(12, 1)), zone("PBT", null, "offline"), zone("NAMOIN", at(10, 3))],
    range: decembre, previousCents: 6200, conversion: { attempted: 133, paid: 22 }, gateway: null,
    locale: "fr", t: adminFr.finance.sales, now: at(12, 11), ...o,
  });

test("une colonne par jour jusqu'à un mois, par semaine, puis par mois", () => {
  assert.equal(colonnes(decembre, []).debuts.length, 11);
  assert.equal(colonnes({ from: at(12, 1, 0), to: fin(12, 31) }, []).unite, "day");
  const semaines = colonnes({ from: at(9, 12, 0), to: fin(12, 11) }, []);
  assert.deepEqual([semaines.unite, semaines.debuts.length], ["week", 13]);
  // ?from=0001-01-01 : pas 24 000 colonnes, seulement les mois qui vendent.
  const mois = colonnes({ from: new Date(1, 0, 1), to: fin(12, 11) }, [at(12, 4), at(10, 3)]);
  assert.deepEqual([mois.unite, mois.debuts.map((d) => d.getMonth() + 1)], ["month", [10, 11, 12]]);
});

test("chaque vente tombe dans la colonne de son jour, minuit compris", () => {
  // Rangées de la plus récente à la plus ancienne : le 10 à 23 h, le 4 et le 1er à minuit.
  assert.deepEqual(vue().sales.map((s) => s.col), [9, 3, 0]);
});

test("les zones qui n'ont rien vendu sont nommées, la plus récente d'abord", () => {
  const v = vue();
  assert.equal(v.title, "2 zones vendent en ligne, 2 n’ont rien vendu");
  assert.deepEqual(v.silent.map((z) => [z.name, z.note]), [
    ["NAMOIN", "dernière vente le 3 octobre"],
    ["PBT", "jamais vendu en ligne, routeur hors ligne"],
  ]);
});

test("sous un filtre de caisse, on n'accuse aucune zone de ne pas vendre", () => {
  const v = vue({ gateway: "SasPay" });
  assert.deepEqual(v.silent, []);
  assert.equal(v.title, "SasPay : 3 ventes en ligne");
  assert.doesNotMatch(v.text, /clients/);
});

test("le texte compare à la même période du mois d'avant", () => {
  assert.match(vue().text.replace(/\s/g, " "), /^4 000 F encaissés du 1er au 11 décembre, contre 6 200 F du 1er au 11 novembre\. 22 clients sur 133/);
  // Mars entier se compare à février entier, pas à « 31 février ».
  const fevrier = periodePrecedente({ from: at(3, 1, 0), to: fin(3, 31) });
  assert.deepEqual([fevrier.from.getMonth(), fevrier.from.getDate(), fevrier.to.getMonth(), fevrier.to.getDate()], [1, 1, 1, 28]);
  const semaine = periodePrecedente({ from: at(12, 5, 0), to: fin(12, 11) });
  assert.deepEqual([semaine.from.getDate(), semaine.from.getMonth(), semaine.to.getDate()], [28, 10, 4]);
});

test("aucune vente : on le dit, sans colonne vide ni division", () => {
  const v = vue({ sales: [] });
  assert.equal(v.title, "Aucune vente sur cette période");
  assert.equal(v.silent.length, 4);
});
