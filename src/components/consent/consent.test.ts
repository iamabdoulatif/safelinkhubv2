import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConsent } from "./consent";

test("choix de cookies : valide 6 mois, puis redemandé ; illisible = pas de choix", () => {
  const now = Date.UTC(2026, 11, 7);
  const raw = (at: number) => JSON.stringify({ v: 1, analytics: true, marketing: false, at });
  assert.deepEqual(parseConsent(raw(now - 1000), now), { v: 1, analytics: true, marketing: false, at: now - 1000 });
  assert.equal(parseConsent(raw(now - 1000 * 60 * 60 * 24 * 200), now), null);
  assert.equal(parseConsent("{oops", now), null);
  assert.equal(parseConsent(null, now), null);
});
