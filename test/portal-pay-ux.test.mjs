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
  // v4 : Orange seulement (page Max it) — jamais MTN/Moov (push d'avance).
  assert.match(page, /const prefetchBase = hasV4\s*\? \["orange_money", "djamo"\]\s*:/);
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
  assert.match(route, /for \(const provider of providers\) \{/);
  assert.match(route, /if \(!viaSaspay && !viaGenius && saspayNetwork\(methodRaw\) && available\.has\("saspay"\)\) \{\s*return retry\(\{ viaSaspay: true \}\);/);
  assert.match(route, /body: JSON\.stringify\(\{ \.\.\.body, \.\.\.extra \}\)/);
  assert.match(route, /paymentMethod !== "wave" && methodRaw !== "mtn_money"/);
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /Ouvrir la page de paiement/);
});

// 08/12/2026 (matin) : Max it s'ouvre SUR le paiement (lien d'app Orange
// mpayment…/mpayment/abstract/*, iOS + Android) ; #144*82# seulement sans l'app.
test("Orange (Chrome Android, iPhone) : Max it d'abord, code #144*82# sans l'app", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /const orangeGuided = \(method: string\) => method === "orange_money" && !androidCaptive && \(android \|\| ios\);/);
  // Android : intent sur la page de paiement (repli #sans-app) ; iPhone : lien universel.
  assert.match(src, /payPage \? appPayHref\(orange, url, noAppUrl\(\)\) : appLaunchHref\(orange, noAppUrl\(\)\)/);
  assert.match(src, /: payPage \? url : null;/);
  assert.match(src, /const appFirst = Boolean\(appHref\) && !noApp;/);
  // Ouverture auto de Max it sur la page de paiement (Chrome Android).
  assert.match(src, /a\.kind === "redirect" && isAppPayPage\(panel\.method, a\.url\)\s*\? appPayHref\(app, a\.url, autoFallback\(\)\)/);
  // Sans l'app : code #144*82# puis page Orange.
  assert.match(src, /href=\{ussdHref\("#144\*82#"\)\}/);
  assert.match(src, />\s*Payer avec Orange Money\s*</);
  assert.match(src, /Pas d’application \? Payer avec le code #144\*82#/);
});

// iPhone : MoMo/Moov n'ont aucun lien d'app iOS. Code USSD : fermer la fenêtre
// par ✓ garde le Wi-Fi (voie de paiement), la connexion se fait seule (MAC).
test("iPhone : code USSD avec ✓ d'abord quand la voie est ouverte", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /\{captive && wavePrep\?\.lane \? \(/);
  assert.match(src, /Touchez d’abord <b>✓<\/b> en haut à droite : le Wi-Fi reste connecté/);
});

// 08/12/2026 07:53 : plus de saisie du numéro avant l'ouverture de l'app (le
// contrôle numéro ↔ opérateur de #227 bloquait Orange). La tuile Orange
// (préparée dès le chargement en v4 : page Max it, rien envoyé au téléphone)
// est un VRAI lien d'app : Max it s'ouvre en un tap.
test("pas de saisie du numéro ; tuile Orange = lien d'app Max it direct", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.doesNotMatch(src, /phoneOperatorMismatch|phoneFix|Payer avec ce numéro/);
  assert.match(src, /href=\{android \? appPayHref\(OPERATOR_APPS\.orange_money, url, noAppUrl\(\)\) : url\}/);
  const route = await read("src/app/api/portal/[slug]/pay/route.ts");
  assert.doesNotMatch(route, /phoneMismatch/);
  const page = await read("src/app/portal/pay/page.tsx");
  assert.match(page, /const prefetchBase = hasV4\s*\? \["orange_money", "djamo"\]/);
});

// 08/12/2026 (10 h) : bascule automatique entre agrégateurs (prestataires
// Genius Pay dans l'ordre, puis SasPay ; Wave SasPay → Genius Pay) et Djamo
// ouvert SUR le paiement en un tap, comme Max it.
test("bascule automatique d'agrégateur ; Djamo = lien d'app en un tap", async () => {
  const route = await read("src/app/api/portal/[slug]/pay/route.ts");
  // SasPay refuse → Genius Pay (une seule bascule par sens).
  assert.match(route, /if \(!viaSaspay && available\.has\("genius_pay"\)\) \{[\s\S]{0,240}return retry\(\{ viaGenius: true \}\);/);
  assert.match(route, /viaGenius \|\| \(!viaSaspay && operatorGoesToGenius\(/);
  assert.match(route, /\(gateway === "saspay" \|\| viaSaspay\) && !operatorViaGenius/);
  // Genius Pay v1 refuse (ex. Wave) → SasPay aussi.
  assert.equal(route.match(/return retry\(\{ viaSaspay: true \}\);/g)?.length, 2);
  // Djamo sans numéro : préparé au chargement sans rien notifier.
  assert.match(route, /phone: methodRaw === "djamo" \? "" : order\.phone/);
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  // Tuile : paquet forcé sur Chrome Android, repli page web ; iPhone : lien universel.
  assert.match(src, /href=\{android && !androidCaptive && app && isAppPayPage\(m\.id, link\) \? appPayHref\(app, link, link\) : link\}/);
  // Préparé après le tap : ouverture auto (Chrome Android).
  assert.match(src, /window\.location\.href = appPayHref\(app, prep\.checkoutUrl, prep\.checkoutUrl\);/);
});

// 17/12/2026 : le menu « Choisir un moyen de paiement » tardait à s'ouvrir — un
// <button> React ne répond qu'après le chargement du JavaScript. <details>
// natif : ouvert au 1er tap, et toujours ouvert après le rechargement de la voie.
test("menu des moyens : ouverture native, sans attendre le JavaScript", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /<details\s+ref=\{menuRef\}[\s\S]*?<summary\s+className=\{styles\.selectTrigger\}/);
  assert.doesNotMatch(src, /setMenuOpen\(\(o\) => !o\)/);
  assert.match(src, /if \(menuRef\.current\?\.open\) next\.searchParams\.set\("menu", "1"\);/);
  const page = await read("src/app/portal/pay/page.tsx");
  // 02/01/2027 : ouvert d'office, un toucher de moins avant de payer.
  assert.match(page, /^\s+menuOpen$/m);
});

// 02/01/2027 : MTN/Moov → l'app d'abord, jamais de code à taper au premier plan
// quand on peut l'ouvrir ; il reste en secours, replié.
test("MTN/Moov : bouton de l'app, code USSD replié", async () => {
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.match(src, /const foldUssd = appFirst \|\| \(ios && !captive\);/);
  assert.match(src, /\) : ios && !captive && app \? \(/);
});

// 02/01/2027 : MTN par la page Paystack (clé v4), à la demande de l'exploitant.
// Moov n'y va jamais (Paystack ne le propose pas en Côte d'Ivoire) ; un refus
// de Paystack repasse par la demande directe sur le téléphone.
test("MTN → Paystack en un toucher, Moov jamais, repli sans boucle", async () => {
  const route = await read("src/app/api/portal/[slug]/pay/route.ts");
  assert.match(route, /payerInCI && methodRaw === "mtn_money" && body\.noPaystack !== true/);
  assert.match(route, /if \(mtnPaystack\) return retry\(\{ noPaystack: true \}\);/);
  const src = await read("src/app/portal/pay/PayMethods.tsx");
  assert.equal(src.match(/m\.id === "mtn_money" && mtnPage \? payOnPage\(m\.id\)/g)?.length, 2);
  // L'onglet d'origine suit le paiement : code et connexion sans retour de Paystack.
  assert.match(src, /win\.location\.href = url;\s*window\.location\.assign\(paidUrlFor\(d\.orderId\)\);/);
});
