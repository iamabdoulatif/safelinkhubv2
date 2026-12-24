import assert from "node:assert/strict";
import { test } from "node:test";
import { NOMS_LOCAUX, prononcer } from "./prononciation";

test("les noms d'ici sont dits, pas épelés, avec ou sans accent", () => {
  assert.equal(prononcer("Le routeur HSPT-ADJA est en ligne."), "Le routeur hotspot Adjah est en ligne.");
  assert.equal(prononcer("Hadja, Attécoubé, ATTECOUBE, brounon"), "Adjah, Atté-coubé, Atté-coubé, Brou-non");
  assert.equal(prononcer("MIRADOR-WIFI à Port-Bouët"), "Mirador-Wifi à Port-Bouette");
});

test("le reste ne bouge pas : sigles, versions, mots qui contiennent un nom", () => {
  for (const texte of ["DHCP et HTTPS", "RB4011 en 7.24.4", "MikHmon sur MikroTik", "Adjamé", "MTN, VPN"]) assert.equal(prononcer(texte), texte);
  assert.ok(NOMS_LOCAUX.length < 80);
});
