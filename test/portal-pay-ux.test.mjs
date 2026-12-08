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
  // Le webhook et le cron écrivent EN PREMIER : ils doivent garder le motif.
  const hook = await read("src/app/api/payments/saspay/webhook/route.ts");
  assert.match(hook, /failureReason: st\.failureReason \|\| "Paiement échoué ou annulé\."/);
  const rec = await read("src/lib/portal/reconcile.ts");
  assert.match(rec, /failureReason: payment\.failureReason \|\| "Paiement échoué ou annulé\."/);
});

// MTN/Moov : l'ouverture auto est bloquée par Chrome si la passerelle tarde →
// le bouton « Ouvrir MoMo app » est le bouton principal (vrai tap).
test("push : bouton principal pour ouvrir l'app de l'opérateur", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /className=\{appFirst \? styles\.primaryButton : styles\.secondaryButton\}\s*href=\{appLaunchHref\(app, noAppUrl\(\)\)\}/);
  // Le bouton ne disparaît jamais : « app absente » ne change que l'ordre.
  assert.match(src, /const canOpenApp = Boolean\(app\) && android && !androidCaptive;/);
  assert.match(src, />\s*Ouvrir \{app\.app\}\s*</);
});

// Sans app : le code USSD (tel:) en bouton principal, app absente détectée par
// le repli #sans-app de l'intent ; étapes en pictos.
test("sans app : code USSD mis en avant, repli #sans-app", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /#sans-app/);
  assert.match(src, /href=\{ussdHref\(app\.ussd\)\}/);
  assert.match(src, /className=\{styles\.paySteps\}/);
  const apps = await read("src/lib/portal/operator-apps.ts");
  assert.match(apps, /fallbackUrl \?\? storeHref\(app, false\)/);
});

// 08/12/2026 : MTN via GeniusPay partait sur une page Paystack qui échoue →
// PawaPay forcé (demande au téléphone, app MoMo ouverte) ; Orange sur Android
// (Chrome) : panneau guidé #144*82# / app Orange avant la page Orange.
test("Auto : prestataire forcé sans Paystack, repli SasPay, pas de checkout hébergé pour MTN", async () => {
  const route = await read("src/app/api/portal/[slug]/pay/route.ts");
  assert.match(route, /const provider = V4_PORTAL_PROVIDER\[methodRaw\];/);
  assert.match(route, /if \(gateway === "saspay" && !viaSaspay && saspayNetwork\(methodRaw\)\)/);
  assert.match(route, /body: JSON\.stringify\(\{ \.\.\.body, viaSaspay: true \}\)/);
  assert.match(route, /paymentMethod !== "wave" && methodRaw !== "mtn_money"/);
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /Ouvrir la page de paiement/);
});

test("Orange Android (Chrome) : composer #144*82#, ouvrir l'app Orange, puis payer", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /const orangeGuided = \(method: string\) => method === "orange_money" && android && !androidCaptive;/);
  assert.match(src, /href=\{ussdHref\("#144\*82#"\)\}/);
  assert.match(src, /href=\{appLaunchHref\(OPERATOR_APPS\.orange_money, noAppUrl\(\)\)\}/);
  assert.match(src, />\s*Payer avec Orange Money\s*</);
});
