import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { estCreateur, ficheCreateur } from "./createur";

afterEach(() => void delete process.env.NOURA_CREATEUR_PRIVE);

test("le créateur se reconnaît à son compte, pas à un nom que chacun peut prendre", () => {
  assert.ok(estCreateur({ role: "superadmin", name: "Bamba Aboulatif", email: "x@y.ci" }));
  assert.ok(estCreateur({ role: "superadmin", name: "Admin", email: "abdoulatif@y.ci" }));
  assert.ok(!estCreateur({ role: "owner", name: "Bamba Aboulatif", email: "aboulatif@y.ci" }));
  assert.ok(!estCreateur({ role: "superadmin", name: "Support", email: "equipe@y.ci" }));
});

test("sa naissance n'est donnée qu'à lui", () => {
  process.env.NOURA_CREATEUR_PRIVE = "né le 1er janvier";
  assert.match(ficheCreateur(true), /né le 1er janvier/);
  assert.doesNotMatch(ficheCreateur(false), /né le 1er janvier/);
  for (const lui of [true, false]) assert.match(ficheCreateur(lui), /Bamba Aboulatif/);
});
