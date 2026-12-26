import test from "node:test";
import assert from "node:assert/strict";
import { countUnsaved, fillHours, orderFleet, type FleetCell } from "./reseau.ts";

const cell = (name: string, status: string, clients = 0): FleetCell => ({ id: name, name, status, clients, seenAt: null });

test("les pannes passent devant, puis les zones les plus fréquentées", () => {
  const noms = orderFleet([cell("a", "online", 3), cell("b", "pending"), cell("c", "online", 9), cell("d", "offline")]).map((c) => c.name);
  assert.deepEqual(noms, ["d", "b", "c", "a"]);
});

test("une heure sans relevé reste vide, jamais zéro", () => {
  const now = 100 * 3_600_000 + 5;
  const heures = fillHours([{ at: 99 * 3_600_000 + 42, down: 12, up: 0 }], now);
  assert.equal(heures.length, 24);
  assert.deepEqual(heures[22], { at: 99 * 3_600_000, down: 12, up: 0 });
  assert.equal(heures[23].down, null);
});

test("un routeur éteint sans copie récente compte, une installation en cours non", () => {
  const rows = [cell("a", "online"), cell("b", "offline"), cell("c", "offline"), cell("d", "pending"), cell("e", "installing")];
  assert.equal(countUnsaved(rows, new Set(["a", "c"])), 1);
});
