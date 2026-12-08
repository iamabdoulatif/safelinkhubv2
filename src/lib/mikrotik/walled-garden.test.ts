import assert from "node:assert/strict";
import { test } from "node:test";
import { PAYMENT_WALLED_GARDEN_HOSTS, wildcardDomains } from "./walled-garden";

test("app MoMo : son API *.momo.africa est autorisée avant connexion (sinon « Erreur réseau »)", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.momo.africa"));
  assert.ok(wildcardDomains().includes("momo.africa"));
});

test("app Moov Money : ses serveurs *.greenpayci.com sont autorisés avant connexion", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.greenpayci.com"));
  assert.ok(wildcardDomains().includes("greenpayci.com"));
});
