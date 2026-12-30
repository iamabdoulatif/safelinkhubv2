import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFee, parseGeniusFees, parseSaspayFees } from "./fees";

const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
const show = (fees: Parameters<typeof formatFee>[0][]) => fees.map((f) => plain(formatFee(f, "XOF", "fr-FR", "à")));

test("SasPay : tarifs du compte, encaissement et retrait", () => {
  const [ci, ...others] = parseSaspayFees([
    {
      country_code: "CI", network_code: "orange_ci",
      payin: { available: true, tiers: [{ percent: "2.500", fixed: "0.00", floor_amount: "50.00", cap_amount: null, fee_charge_mode: "ADD_ON" }] },
      payout: { available: true, tiers: [{ percent: "1.800", fixed: "0.00", floor_amount: null, cap_amount: "5000.00", fee_charge_mode: "DEDUCTED" }] },
    },
    { country_code: "CI", network_code: "mtn_ci", payin: { available: false, tiers: [{ percent: "9" }] }, payout: { available: false, tiers: [] } },
  ]);
  assert.equal(others.length, 0);
  assert.equal(ci.rows.length, 1); // MTN indisponible dans les deux sens : pas affiché
  assert.deepEqual(show(ci.rows[0].payin), ["2,5 % (min 50 F)"]);
  assert.equal(ci.rows[0].payin[0].byCustomer, true);
  assert.deepEqual(show(ci.rows[0].payout), ["1,8 % (max 5 000 F)"]);
});

test("Genius Pay : retraits lus sur ses rails, encaissements du tarif public", () => {
  const rail = { country: "CI", currency: "XOF", enabled: true, fee_fixed: 0, fee_rate: 0.025, operators: ["wave"], priority: 2 };
  const [ci, sn] = parseGeniusFees([
    rail,
    { ...rail, fee_rate: 0.029, fee_fixed: 100, priority: 1 },
    { ...rail, fee_rate: 0.01, priority: 0, enabled: false },
    { ...rail, country: "SN" },
  ]);
  const wave = ci.rows.find((r) => r.method === "Wave")!;
  assert.deepEqual(show(wave.payin), ["2,5 % + 100 F"]);
  assert.deepEqual(show(wave.payout), ["2,9 % + 100 F"]); // priorité 1, rail fermé ignoré
  assert.deepEqual(show(ci.rows.find((r) => r.method.startsWith("MTN"))!.payin), ["4,5 à 6 % + 100 F"]);
  assert.deepEqual(sn.rows.map((r) => [r.payin.length, r.payout.length]), [[0, 1]]); // tarif public relevé pour la CI seulement
});
