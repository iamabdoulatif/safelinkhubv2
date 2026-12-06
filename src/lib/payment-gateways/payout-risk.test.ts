import assert from "node:assert/strict";
import { test } from "node:test";
import { holdHoursFor, scorePayout, type PayoutRiskFacts } from "./payout-risk";

const calm: PayoutRiskFacts = {
  amountFcfa: 20_000,
  newBeneficiary: false,
  orgAgeDays: 400,
  countLast24h: 0,
  amountLast24h: 0,
  avgPastFcfa: 25_000,
  kycApproved: true,
};

test("retrait habituel : score 0, réserve courte après validation", () => {
  assert.deepEqual(scorePayout(calm), { score: 0, reasons: [] });
  assert.equal(holdHoursFor(0), 1);
});

test("nouveau numéro seul : réserve longue (24 h) après validation", () => {
  const r = scorePayout({ ...calm, newBeneficiary: true });
  assert.equal(r.score, 30);
  assert.equal(holdHoursFor(r.score), 24);
});

test("compte neuf + nouveau numéro + gros montant : score élevé motivé", () => {
  const r = scorePayout({ ...calm, newBeneficiary: true, orgAgeDays: 3, amountFcfa: 250_000, avgPastFcfa: null });
  assert.ok(r.score >= 60);
  assert.ok(r.reasons.includes("Montant élevé (≥ 200 000 FCFA)"));
});

test("rafale 24 h et saut par rapport à la moyenne comptés ; score plafonné à 100", () => {
  const r = scorePayout({ ...calm, amountFcfa: 150_000, countLast24h: 4, amountLast24h: 400_000 });
  assert.deepEqual(r.reasons, ["Montant > 3× la moyenne des retraits", "3 retraits ou plus en 24 h", "Plus de 500 000 FCFA en 24 h"]);
  const max = scorePayout({ amountFcfa: 900_000, newBeneficiary: true, orgAgeDays: 0, countLast24h: 9, amountLast24h: 9e6, avgPastFcfa: 1, kycApproved: false });
  assert.equal(max.score, 100);
});

test("devise hors FCFA : signalée au superadmin, sans points", () => {
  const r = scorePayout({ ...calm, foreignCurrency: true });
  assert.equal(r.score, 0);
  assert.deepEqual(r.reasons, ["Devise hors FCFA : seuils non applicables"]);
});
