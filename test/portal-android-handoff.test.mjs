import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

// Vidéo du 07/12/2026 : dans la fenêtre Wi-Fi Android, le lien Wave finissait sur
// « Continuer quand même dans le navigateur » → navigateur par défaut (VidMate).
// En captif Android : intent Wave forcé, repli = lien par SMS à soi-même (plus
// de guide « copier → Chrome »), Orange par code #144*82# chez SasPay.
test("fenêtre Wi-Fi Android : app Wave forcée, SMS à soi-même en repli", async () => {
  const src = await readFile(new URL("../src/app/portal/pay/PayMethods.tsx", import.meta.url), "utf8");
  assert.match(src, /setAndroidCaptive\(inCaptive && isAndroid\)/);
  // L'app Wave est FORCÉE (intent:// package com.wave.personal) ; le guide reste en repli.
  // Dans la fenêtre Wi-Fi WebView : wave://capture (le bouton de Wave, qui y ouvre l'app).
  assert.match(src, /android \? \(\(androidCaptive \? waveAppHref\(wavePrep!\.checkoutUrl\) : waveIntentHref\(/);
  // Chrome Android aussi : vrais liens (plus d'about:blank → « Finaliser le paiement »).
  assert.match(src, /const linkMode = captive \|\| android;/);
  assert.match(src, /CAPTIVE_OPERATORS\.includes\(m\.id\) && linkMode/);
  assert.doesNotMatch(src, /e\.preventDefault\(\);\s*setHandoff\(/);
  assert.match(src, /href=\{`sms:\+\$\{phone/);
  assert.doesNotMatch(src, /collez-le dans la barre d’adresse/);
  assert.match(src, /captive: false, android: androidCaptive \}/);
});

// MTN MoMo : l'app s'ouvre seule à la demande de paiement (Android hors
// fenêtre Wi-Fi, où intent:// est refusé), une fois par commande.
test("MTN / Moov : ouverture auto de l'app, hors fenêtre Wi-Fi Android", async () => {
  const src = await readFile(new URL("../src/app/portal/pay/PayMethods.tsx", import.meta.url), "utf8");
  assert.match(src, /const app = OPERATOR_APPS\[panel\.method\];/);
  assert.match(src, /if \(!app \|\| !android \|\| androidCaptive \|\| pushAppLaunched\.current === panel\.orderId\) return;/);
  // Ouverture SANS tap direct : dans les 4 s du tap du client, un repli veut
  // dire « app absente » (#sans-app → code USSD) ; au-delà, Chrome a pu la
  // bloquer : ancre neutre (#ouvrir-app), le bouton « Ouvrir l'app » reste.
  assert.match(src, /const autoFallback = \(\) => noAppUrl\(performance\.now\(\) - tapAt\.current > 4000\);/);
  assert.match(src, /a\.kind === "push"\s*\? appLaunchHref\(app, autoFallback\(\)\)/);
  assert.match(src, /window\.location\.href = href;/);
});

// 08/12/2026 : MoMo s'ouvre dès le tap (Chrome Android), même si l'agrégateur
// refuse ensuite la demande ; pas de 2e ouverture quand la demande arrive.
test("MoMo et Moov Money ouverts au tap, même si l'agrégateur refuse", async () => {
  const src = await readFile(new URL("../src/app/portal/pay/PayMethods.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(!opts\.auto && \(method === "mtn_money" \|\| method === "moov_money"\) && android && !androidCaptive\) \{\s*appOpenedAtTap\.current = method;\s*window\.location\.href = appLaunchHref\(OPERATOR_APPS\[method\], noAppUrl\(\)\);/);
  assert.match(src, /if \(a\.kind === "push" && appOpenedAtTap\.current === panel\.method\) return;/);
  assert.match(src, /setError\(d\.error \|\| "Paiement impossible\. Réessayez\."\);/);
});
