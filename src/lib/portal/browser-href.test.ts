import assert from "node:assert/strict";
import { test } from "node:test";
import { isCaptiveBrowser, waveAppHref, waveQrHref } from "./browser-href";

const IOS_CNA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID_WV = "Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";

test("isCaptiveBrowser : CNA iOS et WebView Android oui, Safari et desktop non", () => {
  assert.equal(isCaptiveBrowser(IOS_CNA), true);
  assert.equal(isCaptiveBrowser(ANDROID_WV), true);
  assert.equal(isCaptiveBrowser(IOS_SAFARI), false);
  assert.equal(isCaptiveBrowser(DESKTOP), false);
});

test("waveAppHref : schéma wave://capture vers pay.wave.com (comme le bouton de Wave)", () => {
  const u = "https://pay.wave.com/c/cos-abc?a=1000&c=XOF&m=GENIUS%20GROUPS";
  assert.equal(waveAppHref(u), `wave://capture/${u}`);
  assert.equal(waveAppHref("https://qr.pay.wave.com/c/cos-abc?a=1000&c=XOF"), "wave://capture/https://pay.wave.com/c/cos-abc?a=1000&c=XOF");
  assert.equal(waveAppHref("https://checkout.paystack.com/x"), null);
  assert.equal(waveAppHref("pas une url"), null);
});

test("waveQrHref : même checkout sur qr.pay.wave.com", () => {
  assert.equal(
    waveQrHref("https://pay.wave.com/c/cos-abc?a=1000&c=XOF"),
    "https://qr.pay.wave.com/c/cos-abc?a=1000&c=XOF",
  );
  assert.equal(waveQrHref("https://checkout.paystack.com/x"), null);
});

test("waveIntentHref : force l'app Wave (package), repli sur le lien qr", async () => {
  const { waveIntentHref } = await import("./browser-href");
  assert.equal(
    waveIntentHref("https://pay.wave.com/c/cos-abc?a=1000&c=XOF"),
    "intent://qr.pay.wave.com/c/cos-abc?a=1000&c=XOF#Intent;scheme=https;package=com.wave.personal;S.browser_fallback_url=https%3A%2F%2Fqr.pay.wave.com%2Fc%2Fcos-abc%3Fa%3D1000%26c%3DXOF;end",
  );
  assert.equal(waveIntentHref("https://checkout.paystack.com/x"), null);
});
