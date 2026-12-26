import assert from "node:assert/strict";
import test from "node:test";
import { rowMotion } from "./gridMotion";

test("un repli déplace les lignes conservées sans les faire clignoter", () => {
  assert.deepEqual(rowMotion(287, false, 520), { from: 287, opacity: 1, duration: 240 });
  assert.deepEqual(rowMotion(-287, false, 520), { from: -287, opacity: 1, duration: 240 });
  assert.equal(rowMotion(0, false, 520), null);
  assert.equal(rowMotion(0.5, true, 520), null);
});

test("les lignes entrantes et celles venant de hors champ apparaissent en fondu", () => {
  const entry = { from: -6, opacity: 0, duration: 180 };
  assert.deepEqual(rowMotion(undefined, false, 520), entry);
  assert.deepEqual(rowMotion(undefined, true, 520), entry);
  assert.deepEqual(rowMotion(800, true, 520), entry);
  assert.deepEqual(rowMotion(-800, true, 520), entry);
});

test("les déplacements sont bornés pour les longues listes et les petites fenêtres", () => {
  assert.equal(rowMotion(5000, false, 720)?.from, 512);
  assert.equal(rowMotion(-5000, false, 300)?.from, -300);
  assert.equal(rowMotion(-350, true, 600)?.from, -96);
  assert.equal(rowMotion(44, true, 600)?.from, 44);
});
