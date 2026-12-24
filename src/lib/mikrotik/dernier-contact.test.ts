import assert from "node:assert/strict";
import { test } from "node:test";
import { dernierContact } from "./dernier-contact";

test("hors ligne : le début de la coupure, jamais l'heure du dernier essai", () => {
  const essai = new Date("2026-12-24T15:00:00Z");
  const coupure = new Date("2026-12-11T12:00:00Z");
  assert.equal(dernierContact({ status: "online", lastSyncAt: essai, offlineAlertedAt: null }), essai);
  assert.equal(dernierContact({ status: "offline", lastSyncAt: essai, offlineAlertedAt: coupure }), coupure);
  assert.equal(dernierContact({ status: "offline", lastSyncAt: essai, offlineAlertedAt: null }), null);
});
