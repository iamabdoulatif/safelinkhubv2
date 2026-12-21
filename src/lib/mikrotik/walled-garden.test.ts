import assert from "node:assert/strict";
import { test } from "node:test";
import { PAYMENT_WALLED_GARDEN_HOSTS, addressListDnsEntries, walledGardenHosts, wildcardDomains } from "./walled-garden";

test("app MoMo : son API *.momo.africa est autorisée avant connexion (sinon « Erreur réseau »)", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.momo.africa"));
  assert.ok(wildcardDomains().includes("momo.africa"));
});

test("app Djamo : son API *.djamo.io est autorisée avant connexion (sinon erreur à l'ouverture)", () => {
  assert.ok(wildcardDomains().includes("djamo.io"));
  const hosts = walledGardenHosts("safelinkhub.io");
  for (const h of ["apiv2-production-civ.djamo.io", "authv2-production-civ.djamo.io", "atlas-production-civ.djamo.io"]) {
    assert.ok(hosts.includes(h), h);
  }
});

test("app Moov Money : ses serveurs *.greenpayci.com sont autorisés avant connexion", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.greenpayci.com"));
  assert.ok(wildcardDomains().includes("greenpayci.com"));
});

// 08/12/2026 : serveurs NOMMÉS des apps MoMo / Moov (Flooz) en plus des jokers —
// entrées concrètes = ouvertes par adresse (walled-garden ip) dès l'installation,
// même quand le téléphone ne redemande pas le DNS au routeur.
test("MoMo et Moov : serveurs nommés autorisés, lien d'app MoMo compris", () => {
  const hosts = walledGardenHosts("safelinkhub.io");
  for (const h of [
    "appbiz.momo.africa",
    "mobile.momo.africa",
    "app.momo.africa",
    "www.momo.africa",
    "momo.mtn.ci",
    "mtnmymomo.onelink.me",
    "www.moov-africa.ci",
    "www.greenpayci.com",
    "crm.greenpayci.com",
    "routinecommercial.greenpayci.com",
  ]) {
    assert.ok(hosts.includes(h), h);
  }
  // onelink.me n'est couvert par aucun joker → sa propre entrée DNS FWD.
  assert.ok(addressListDnsEntries().some((e) => e.name === "mtnmymomo.onelink.me" && !e.matchSubdomain));
});

test("FeexPay : son site et les pages opérateur où il envoie le client passent avant connexion", () => {
  assert.ok(walledGardenHosts("safelinkhub.io").includes("feexpay.me"));
  // pay.wave.com, mpayment.orange-money.com, pay.djamo.com, sous-domaines FeexPay.
  for (const d of ["feexpay.me", "wave.com", "orange-money.com", "djamo.com"]) assert.ok(wildcardDomains().includes(d), d);
});
