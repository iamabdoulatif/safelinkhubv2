import assert from "node:assert/strict";
import test from "node:test";
import { resolveRange } from "../dashboard/range";
import { salesCsv } from "./summary";

const at = (d: number, h = 10) => new Date(2026, 8, d, h);

test("le CSV échappe les séparateurs", () => {
  const csv = salesCsv([{ createdAt: at(3), username: 'a;b', phone: "+2250102", customerName: "Jean Kouassi", customerEmail: "jean@ex.com", paymentReference: "GP123", routerName: null, packageName: 'x"y', priceCents: 200, commissionCents: 0 }]);
  assert.match(csv.split("\n")[1], /;GP123;"a;b";Jean Kouassi;jean@ex\.com;\+2250102;;"x""y";200;0$/);
});

test("le CSV dit quelle passerelle a encaissé (pas que GeniusPay)", () => {
  const csv = salesCsv([{ createdAt: at(3), username: "t1", phone: "2250505", customerName: null, customerEmail: null, paymentReference: "9afd", gateway: "SasPay", routerName: "MAMBA", packageName: "05-JOURS", priceCents: 500, commissionCents: 0 }]);
  assert.match(csv.split("\n")[0], /^Date;Passerelle;Référence;Ticket/);
  assert.match(csv.split("\n")[1], /;SasPay;9afd;t1;/);
});

test("la période par défaut va du 1er du mois à aujourd'hui", () => {
  const r = resolveRange({}, at(24, 15));
  assert.equal(r.fromParam, "2026-09-01");
  assert.equal(r.toParam, "2026-09-24");
  assert.equal(r.activePreset, "month");
  // Bornes inversées : remises dans l'ordre.
  assert.equal(resolveRange({ from: "2026-09-10", to: "2026-09-02" }, at(24)).fromParam, "2026-09-02");
});
