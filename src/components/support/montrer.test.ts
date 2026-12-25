import assert from "node:assert/strict";
import { test } from "node:test";
import { choisir, nomSur, placeLibre } from "./montrer";

test("bouton désigné : accents et casse pardonnés, ambigu ou absent refusé", () => {
  const noms = ["Santé", "Maintenance", "Mettre à jour : Mettre à jour", "Ouvrir : Identifiants", "Ouvrir : Accès local"];
  assert.equal(choisir(noms, "sante"), "Santé");
  assert.equal(choisir(noms, "identifiants"), "Ouvrir : Identifiants");
  assert.equal(choisir(noms, "ouvrir"), undefined);
  assert.equal(choisir(noms, "Supprimer"), undefined);
  assert.equal(choisir(noms, " "), undefined);
});

test("un numéro, un code ou une adresse ne part pas avec les noms de boutons", () => {
  for (const non of ["Appeler 0707123456", "a@b.ci", "Code 48213", "x".repeat(61), ""]) assert.equal(nomSur(non), false, non);
  assert.equal(nomSur("Corriger le canal 5 GHz"), true);
});

test("la conversation s'écarte du bouton, ou avoue qu'elle n'a pas la place", () => {
  const cible = { left: 1000, top: 500, width: 120, height: 40 };
  assert.equal(placeLibre({ left: 20, top: 20, width: 350, height: 500 }, cible, 1280, 800), undefined);
  assert.deepEqual(placeLibre({ left: 900, top: 280, width: 350, height: 500 }, cible, 1280, 800), { left: 8, top: 280 });
  // Téléphone : fenêtre réduite, en bas ; elle passe en haut.
  assert.equal(placeLibre({ left: 47, top: 674, width: 320, height: 130 }, { left: 20, top: 700, width: 300, height: 48 }, 375, 812)?.top, 8);
  assert.equal(placeLibre({ left: 8, top: 100, width: 359, height: 700 }, { left: 20, top: 400, width: 300, height: 48 }, 375, 812), null);
});
