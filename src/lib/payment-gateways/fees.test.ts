import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFee, formatRange, parseGeniusFees, parseSaspayFees } from "./fees";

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

test("SasPay : chaque tarif dit à quels montants il s'applique", () => {
  const tier = { percent: "3.4", fixed: "0.00", floor_amount: null, cap_amount: null, fee_charge_mode: "ADD_ON" };
  const [ci] = parseSaspayFees([
    {
      country_code: "CI", network_code: "orange_ci",
      // Désordonnées exprès : la tranche basse doit sortir en premier.
      payin: { available: true, tiers: [{ ...tier, fixed: "100.00", min_amount: "500.01", max_amount: "1000000.00" }, { ...tier, min_amount: "0.00", max_amount: "500.00" }] },
      payout: { available: true, tiers: [{ ...tier, min_amount: "200.00", max_amount: null }, { ...tier, min_amount: null, max_amount: null }] },
    },
  ]);
  const t = { upTo: "jusqu'à {max} {unit}", between: "de {min} à {max} {unit}", above: "dès {min} {unit}" };
  const ranges = (fees: Parameters<typeof formatRange>[0][]) => fees.map((f) => plain(formatRange(f, "XOF", "fr-FR", t)));
  assert.deepEqual(show(ci.rows[0].payin), ["3,4 %", "3,4 % + 100 F"]);
  assert.deepEqual(ranges(ci.rows[0].payin), ["jusqu'à 500 F", "de 501 à 1 000 000 F"]);
  assert.deepEqual(ranges(ci.rows[0].payout), ["", "dès 200 F"]);
  assert.equal(plain(formatRange({ ...ci.rows[0].payin[1] }, "GHS", "fr-FR", t)), "de 500,01 à 1 000 000 GHS");
});
