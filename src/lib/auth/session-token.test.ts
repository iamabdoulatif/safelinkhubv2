import test from "node:test";
import assert from "node:assert/strict";

import { createSessionToken, isSessionRevoked, signMfaPendingToken, verifyMfaPendingToken, verifySessionToken } from "./session";

// Lue à chaque appel (getSecretKey), pas à l'import.
process.env.AUTH_SECRET = "secret-de-test";

const user = { userId: "u1", orgId: "o1", email: "a@b.c", name: "A", role: "admin" };

test("un jeton de session se vérifie", async () => {
  assert.deepEqual(await verifySessionToken(await createSessionToken(user)), user);
});

test("le jeton « MFA en attente » ne vaut JAMAIS une session", async () => {
  // Faille corrigée : signé avec la même clé et porteur des mêmes champs, il
  // passait pour une session complète — second facteur contourné.
  const mfa = await signMfaPendingToken({ ...user, callback: "/admin" });
  assert.equal(await verifySessionToken(mfa), null);
  assert.equal((await verifyMfaPendingToken(mfa))?.userId, "u1");
});

test("un jeton de session n'ouvre pas l'étape MFA", async () => {
  assert.equal(await verifyMfaPendingToken(await createSessionToken(user)), null);
});

test("un jeton falsifié est refusé", async () => {
  const tok = await createSessionToken(user);
  assert.equal(await verifySessionToken(tok.slice(0, -2) + "xx"), null);
});

test("changer de mot de passe révoque les sessions d'avant, pas celle d'après", () => {
  const coupure = new Date("2026-12-10T14:00:00.700Z");
  const seconde = Math.floor(coupure.getTime() / 1000);
  assert.equal(isSessionRevoked(seconde - 1, coupure), true);
  // La session rouverte dans la foulée porte la même seconde pleine.
  assert.equal(isSessionRevoked(seconde, coupure), false);
  // Compte qui n'a jamais rien changé : personne n'est déconnecté.
  assert.equal(isSessionRevoked(0, null), false);
});

test("un jeton sans compte ne vaut pas une session", async () => {
  const { SignJWT } = await import("jose");
  const autre = await new SignJWT({ role: "superadmin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET));
  assert.equal(await verifySessionToken(autre), null);
});
