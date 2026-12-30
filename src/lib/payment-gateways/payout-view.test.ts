import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fee } from "./fees";
import { availableFor, commissionBpsOn, commissionPossible, formatPayoutPhone, maxPayout, parseCommissionPercent, payoutCommission, payoutFee, payoutSteps, periodProblem, savedAccounts, type PayoutProgress } from "./payout-view";

const fee = (percent: number, o: Partial<Fee> = {}): Fee => ({ percent: [percent], fixed: 0, min: null, max: null, byCustomer: false, from: null, upTo: null, ...o });

test("frais : tranche, minimum, plafond, arrondi au franc supérieur", () => {
  const tiers = [fee(3, { upTo: 500 }), fee(1.1, { from: 500.01, fixed: 100, max: 5000 })];
  assert.equal(payoutFee(100, tiers), 3);
  assert.equal(payoutFee(25_000, tiers), 375); // 275 + 100, sans franc fantôme
  assert.equal(payoutFee(1_000_000, tiers), 5000);
  assert.equal(payoutFee(1001, [fee(1)]), 11);
  assert.equal(payoutFee(100, [fee(1, { min: 50 })]), 50);
  assert.equal(payoutFee(100, undefined), null); // tarif inconnu : jamais 0
  assert.equal(payoutFee(100, [fee(1, { from: 200 })]), null);
});

test("tout retirer : le total tient dans le solde, et pas un franc de plus", () => {
  for (const [solde, tiers] of [[148_500, [fee(1)]], [2927, [fee(1.8, { fixed: 100 })]], [700, [fee(3, { upTo: 500 }), fee(3, { from: 500.01, fixed: 100 })]]] as const) {
    const max = maxPayout(solde, [...tiers]);
    assert.ok(max + payoutFee(max, [...tiers])! <= solde);
    assert.ok(max + 1 + payoutFee(max + 1, [...tiers])! > solde);
  }
  assert.equal(maxPayout(500.9, undefined), 500);
  assert.equal(maxPayout(-3, [fee(1)]), 0);
});

test("solde : par devise, ou par opérateur chez FeexPay", () => {
  assert.equal(availableFor([{ currency: "GHS", amount: 5 }, { currency: "XOF", amount: 8400 }], "XOF", "CI", "Wave"), 8400);
  const feex = [{ label: "WAVE CI", currency: "XOF", amount: 1200 }, { label: "MTN CI", currency: "XOF", amount: 30 }];
  assert.equal(availableFor(feex, "XOF", "CI", "MTN MoMo"), 30);
  assert.equal(availableFor(feex, "XOF", "SN", "Wave"), null);
  assert.equal(availableFor([], "XOF", "CI", "Wave"), null);
});

test("comptes : un par destination, le dernier retrait d'abord", () => {
  const row = { countryCode: "CI", operator: "wave", phone: "+2250700000012", beneficiaryName: null, amountFcfa: 25_000, currency: "XOF", createdAt: new Date("2026-12-22") };
  const list = savedAccounts([row, { ...row, operator: "orange_money" }, { ...row, amountFcfa: 5, createdAt: new Date("2026-11-01") }]);
  assert.deepEqual(list.map((a) => [a.operator, a.lastAmount]), [["wave", 25_000], ["orange_money", 25_000]]);
  assert.equal(formatPayoutPhone("+2250700000012", "225"), "+225\u00a007\u00a000\u00a000\u00a000\u00a012");
});

test("suivi : chaque statut a son étape en cours", () => {
  const now = new Date("2026-12-30T10:30:00Z");
  const p: PayoutProgress = { provider: "saspay", countryCode: "CI", operator: "wave", purpose: "withdrawal", status: "awaiting_approval", createdAt: now, decidedAt: null, releaseAt: null };
  const states = (o: Partial<PayoutProgress>) => payoutSteps({ ...p, ...o }, now).map((s) => s.state).join(" ");
  assert.equal(states({}), "done now todo todo todo");
  assert.equal(states({ status: "scheduled" }), "done done now todo todo");
  assert.equal(states({ status: "submitting" }), "done done done now todo");
  assert.equal(states({ status: "unknown" }), "done done done warn todo");
  for (const status of ["pending", "processing"]) assert.equal(states({ status }), "done done done done now");
  const reserve = (releaseAt: string) => payoutSteps({ ...p, status: "scheduled", releaseAt: new Date(releaseAt) }, now)[2].note;
  assert.match(reserve("2026-12-30T11:24:00Z"), /11:24.*annuler/);
  assert.match(reserve("2026-12-30T10:00:00Z"), /quelques minutes/);
});

test("commission : taux, seuil, et pays du numéro de réception", () => {
  assert.deepEqual(["0", "1,5", "2.25", "20", "20,01", "-1", "1,555", "", "abc"].map(parseCommissionPercent), [0, 150, 225, 2000, null, null, null, null, null]);
  assert.equal(payoutCommission(50_000, 0), 0); // gratuit par défaut
  assert.equal(payoutCommission(50_000, 150), 750);
  assert.equal(payoutCommission(5_000, 150), 0); // 75 F : trop peu pour être versé
  const max = maxPayout(148_500, [fee(1)], 200);
  assert.ok(max + payoutFee(max, [fee(1)])! + payoutCommission(max, 200) <= 148_500);
  assert.ok(max + 1 + payoutFee(max + 1, [fee(1)])! + payoutCommission(max + 1, 200) > 148_500);
  const to = { iso2: "CI", methodId: "orange_money" };
  assert.equal(commissionPossible("saspay", "CI", "wave", to), true);
  assert.equal(commissionPossible("saspay", "SN", "wave", to), false); // un solde par pays
  assert.equal(commissionPossible("feexpay", "CI", "wave", to), false); // un solde par opérateur
  assert.equal(commissionPossible("genius_pay", "CI", "wave", null), false);
});

test("commission sur une période : bornes incluses, puis retour au taux permanent", () => {
  const s = { bps: 0, period: { bps: 300, from: "2027-01-05", to: "2027-01-15" } };
  assert.deepEqual(["2027-01-04", "2027-01-05", "2027-01-15", "2027-01-16"].map((d) => commissionBpsOn(s, d)), [0, 300, 300, 0]);
  assert.equal(commissionBpsOn({ bps: 200, period: { ...s.period, bps: 0 } }, "2027-01-10"), 0); // période gratuite
  assert.equal(commissionBpsOn({ bps: 200, period: null }, "2027-01-10"), 200);
  assert.equal(periodProblem("2027-01-05", "2027-01-05", "2027-01-05"), null); // un seul jour
  assert.match(periodProblem("2027-01-06", "2027-01-05", "2027-01-01")!, /avant/);
  assert.match(periodProblem("2027-01-01", "2027-01-05", "2027-01-06")!, /passée/);
  for (const d of ["", "2027-02-30", "demain", "2027-1-5"]) assert.match(periodProblem(d, "2027-03-05", "2027-01-01")!, /Indiquez/);
});
