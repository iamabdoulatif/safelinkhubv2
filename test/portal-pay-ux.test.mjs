import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");

// Menu des moyens : préparés dès le chargement (plus à l'ouverture du menu),
// jamais de push MTN/Moov d'avance, jamais de panneau ouvert tout seul.
test("paiement : préparation au chargement, sans push ni panneau non demandés", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /if \(!linkMode \|\| !waveSettled \|\| !prefetch\.length \|\| prefetchStarted\.current\) return;/);
  assert.match(src, /!prep\.checkoutUrl && prep\.action && !opts\.auto/);
  assert.doesNotMatch(src, /if \(!menuOpen \|\| !captive \|\| operatorsV4\) return;/);
  assert.match(src, /Préparation des paiements…/);
  const page = await read("src/app/portal/pay/page.tsx");
  assert.match(page, /const prefetch = hasV4\s*\? \[\]/);
});

// Échec : le motif de l'opérateur remonte jusqu'au client.
test("échec SasPay : motif de l'opérateur affiché, pas « échoué ou annulé » muet", async () => {
  const route = await read("src/app/api/portal/[slug]/status/route.ts");
  assert.match(route, /const failureReason = chk\.failureReason \|\| "Paiement échoué ou annulé\."/);
  const saspay = await read("src/lib/payment-gateways/saspay.ts");
  assert.match(saspay, /failure_reason/);
});
