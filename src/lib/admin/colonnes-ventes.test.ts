import assert from "node:assert/strict";
import { test } from "node:test";
import { colonnesVentes, sommet } from "./colonnes-ventes";

const jours = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    vpnAmountFcfa: 100,
    autoSetupAmountFcfa: 1000,
    vpnCount: 1,
    autoSetupCount: 1,
  }));

test("jour, semaine puis mois selon la durée, sans perdre un franc", () => {
  assert.equal(colonnesVentes(jours(25)).length, 25);
  const semaines = colonnesVentes(jours(90));
  assert.ok(semaines.length <= 14);
  // Le 1er janvier 2026 est un jeudi : la première colonne s'arrête au dimanche 4.
  assert.equal(semaines[0].days.at(-1), "2026-01-04");
  assert.equal(colonnesVentes(jours(365)).length, 12);
  for (const n of [25, 90, 365]) {
    assert.equal(colonnesVentes(jours(n)).reduce((s, c) => s + c.vpn + c.autoSetup, 0), n * 1100);
  }
});

test("le sommet de l'axe couvre toujours la plus haute colonne", () => {
  assert.equal(sommet(30000), 30000);
  assert.equal(sommet(31000), 40000);
  assert.equal(sommet(0), 1);
  for (const v of [1, 7, 99, 6387, 146900]) assert.ok(sommet(v) >= v);
});
