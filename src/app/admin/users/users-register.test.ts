import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { userMonogram } from "./users-register";

describe("registre utilisateurs", () => {
  it("construit les monogrammes des utilisateurs", () => {
    assert.equal(userMonogram("Awa Traoré"), "AT");
    assert.equal(userMonogram("  Diallo  "), "DI");
  });
});
