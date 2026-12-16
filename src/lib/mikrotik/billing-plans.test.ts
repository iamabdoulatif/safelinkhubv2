import assert from "node:assert/strict";
import { it } from "node:test";
import { cumulatedExpiry } from "./billing-plans";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const days = (d: Date) => Math.round((d.getTime() - NOW.getTime()) / DAY);

it("garde les jours restants : 5 jours + 1 mois ≈ 35 jours", () => {
  const inFiveDays = new Date(NOW.getTime() + 5 * DAY);
  assert.equal(days(cumulatedExpiry(inFiveDays, "monthly", NOW)), 36); // 21/12 → 21/01
  assert.equal(days(cumulatedExpiry(inFiveDays, "quarterly", NOW)), 5 + 90);
});

it("repart de maintenant quand l'accès a déjà expiré", () => {
  const expired = new Date(NOW.getTime() - 10 * DAY);
  assert.equal(days(cumulatedExpiry(expired, "monthly", NOW)), 31);
  assert.equal(days(cumulatedExpiry(null, "monthly", NOW)), 31);
});
