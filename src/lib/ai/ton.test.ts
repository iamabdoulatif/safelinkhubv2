import assert from "node:assert/strict";
import { test } from "node:test";
import { separerTon } from "./ton";

test("le ton est retiré du texte, reconnu avec ou sans accent, ignoré s'il est inconnu", () => {
  assert.deepEqual(separerTon("[ton:joie]\nGARE est revenu !"), { ton: "joie", texte: "GARE est revenu !" });
  assert.deepEqual(separerTon("[Ton : Curiosité] Étrange."), { ton: "curiosite", texte: "Étrange." });
  assert.deepEqual(separerTon("[ton:rage] Bonjour."), { texte: "Bonjour." });
  assert.deepEqual(separerTon("Le ton : [ether1] est actif."), { texte: "Le ton : [ether1] est actif." });
});
