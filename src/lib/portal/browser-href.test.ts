import assert from "node:assert/strict";
import { test } from "node:test";
import { isCaptiveBrowser, isWaveCheckout, waveAppHref, wavePayHref } from "./browser-href";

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

test("waveAppHref : schéma wave://capture pour pay.wave.com seulement", () => {
  const u = "https://pay.wave.com/c/cos-abc?a=1000&c=XOF";
  assert.equal(waveAppHref(u), `wave://capture/${u}`);
  assert.equal(waveAppHref("https://checkout.paystack.com/x"), null);
  assert.equal(waveAppHref("pas une url"), null);
});

test("wavePayHref : force pay.wave.com (ouvre l'app), jamais le QR qr.pay.wave.com", () => {
  // pay.wave.com reste pay.wave.com.
  assert.equal(
    wavePayHref("https://pay.wave.com/c/cos-abc?a=1000&c=XOF"),
    "https://pay.wave.com/c/cos-abc?a=1000&c=XOF",
  );
  // qr.pay.wave.com (page QR à scanner) est ramené à pay.wave.com.
  assert.equal(
    wavePayHref("https://qr.pay.wave.com/c/cos-abc?a=1000&c=XOF"),
    "https://pay.wave.com/c/cos-abc?a=1000&c=XOF",
  );
  assert.equal(wavePayHref("https://checkout.paystack.com/x"), null);
  assert.equal(wavePayHref("pas une url"), null);
});

test("isWaveCheckout : pay.wave.com et qr.pay.wave.com oui, le reste non", () => {
  assert.equal(isWaveCheckout("https://pay.wave.com/c/cos-abc"), true);
  assert.equal(isWaveCheckout("https://qr.pay.wave.com/c/cos-abc"), true);
  assert.equal(isWaveCheckout("https://checkout.paystack.com/x"), false);
  assert.equal(isWaveCheckout("pas une url"), false);
});
