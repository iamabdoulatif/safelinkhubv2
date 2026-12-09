import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATOR_APPS, appLaunchHref, appPayHref, isAppPayPage, storeHref, ussdHref } from "./operator-apps";

test("boutiques : Play Store par paquet, App Store CI par id", () => {
  const momo = OPERATOR_APPS.mtn_money;
  assert.equal(storeHref(momo, false), "https://play.google.com/store/apps/details?id=mtnft.momo.consumer");
  assert.equal(storeHref(momo, true), "https://apps.apple.com/ci/app/id6532622230");
});

test("MoMo s'ouvre en direct (lien d'app vérifié), repli fiche Play Store", () => {
  const href = appLaunchHref(OPERATOR_APPS.mtn_money);
  assert.match(href, /^intent:\/\/mtnmymomo\.onelink\.me\/XJOt\/ODC#Intent;scheme=https;package=mtnft\.momo\.consumer;/);
  assert.match(href, /S\.browser_fallback_url=https%3A%2F%2Fplay\.google\.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dmtnft\.momo\.consumer;end$/);
});

test("sans lien d'app : ouverture via market://launch", () => {
  const href = appLaunchHref(OPERATOR_APPS.moov_money);
  assert.match(href, /^intent:\/\/launch\?id=ci\.moovmoney\.mmpayapi#Intent;scheme=market;package=com\.android\.vending;/);
});

test("USSD : # encodé", () => {
  assert.equal(ussdHref("#144#"), "tel:%23144%23");
  assert.equal(ussdHref("*133#"), "tel:*133%23");
});

test("appLaunchHref : repli personnalisé (app absente → notre page #sans-app)", () => {
  const href = appLaunchHref(OPERATOR_APPS.mtn_money, "https://x.test/portal/pay?o=1#sans-app");
  assert.ok(href.includes(`S.browser_fallback_url=${encodeURIComponent("https://x.test/portal/pay?o=1#sans-app")}`));
});

test("Djamo : le lien p.djamo.com ouvre l'app Djamo sur le paiement", () => {
  const url = "https://p.djamo.com/payment-link/?type=payment_confirmation&chargeId=c1";
  assert.equal(isAppPayPage("djamo", url), true);
  assert.equal(isAppPayPage("djamo", "https://djamo.com.evil.test/x"), false);
  assert.equal(
    appPayHref(OPERATOR_APPS.djamo, url, url),
    `intent://p.djamo.com/payment-link/?type=payment_confirmation&chargeId=c1#Intent;scheme=https;package=com.djamo.app;S.browser_fallback_url=${encodeURIComponent(url)};end`,
  );
});

test("Orange : la page mpayment…/mpayment/abstract/ ouvre Max it sur le paiement", () => {
  const url = "https://mpayment.orange-money.com/ci/mpayment/abstract/AbC123";
  assert.equal(isAppPayPage("orange_money", url), true);
  assert.equal(isAppPayPage("orange_money", "https://checkout.paystack.com/x"), false);
  assert.equal(isAppPayPage("mtn_money", url), false);
  const href = appPayHref(OPERATOR_APPS.orange_money, url, "https://x.test/portal/pay#sans-app");
  assert.equal(
    href,
    `intent://mpayment.orange-money.com/ci/mpayment/abstract/AbC123#Intent;scheme=https;package=com.orange.myorange.oci;S.browser_fallback_url=${encodeURIComponent("https://x.test/portal/pay#sans-app")};end`,
  );
});
