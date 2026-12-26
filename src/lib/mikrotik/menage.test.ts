import assert from "node:assert/strict";
import { test } from "node:test";
import { grosFichiers, MENAGE_RSC, MENAGE_SOURCE } from "./menage";

test("le collage pose le script entier en une seule commande", () => {
  const lignes = MENAGE_RSC.trim().split("\n");
  assert.equal(lignes.length, 6);
  for (const l of lignes) assert.match(l, /^\/(system|log) /);
  const source = /source="(.*)"$/.exec(lignes[2])?.[1] ?? "";
  assert.equal(source.replace(/\\(n|.)/g, (_, c) => (c === "n" ? "\n" : c)), MENAGE_SOURCE);
  assert.ok(!MENAGE_RSC.includes("?"), "« ? » ouvre l'aide du terminal et casse le collage");
});

test("le ménage ne touche ni aux ventes, ni au stock, ni aux connectés", () => {
  const retraits = MENAGE_SOURCE.match(/\/[a-z ]+ remove/g);
  assert.deepEqual([...new Set(retraits)].sort(), ["/ip hotspot cookie remove", "/ip hotspot user remove", "/system scheduler remove"]);
  const filtre = new RegExp(/comment~"([^"]+)"/.exec(MENAGE_SOURCE)![1]);
  for (const date of ["aug/24/2026 20:15:40", "2026-08-24 20:15:40"]) assert.match(date, filtre);
  for (const autre of ["vc-123-08.24.25-lot", "up-123-08.24.25", "", "payé le 2025-01-01", "2025 clients"]) assert.doesNotMatch(autre, filtre);
  // Fermer l'entrée, puis revérifier session et échéance : une connexion ou un renouvellement entre-temps annule le retrait.
  const ordre = ["hotspot active find", "disabled=yes", "hotspot active find", "get $i comment", "hotspot user remove", "disabled=no\n"];
  ordre.reduce((depuis, bout) => {
    const ou = MENAGE_SOURCE.indexOf(bout, depuis);
    assert.ok(ou > 0, bout);
    return ou + bout.length;
  }, MENAGE_SOURCE.indexOf(":local code"));
});

test("les gros fichiers sont nommés, les petits et les dossiers non", () => {
  assert.deepEqual(
    grosFichiers([{ name: "flash" }, { name: "a.txt", size: "900" }, { name: "x.npk", size: "13631488" }, { name: "y.backup", size: "2.4MiB" }]),
    ["x.npk (13 Mo)", "y.backup (2 Mo)"],
  );
});
