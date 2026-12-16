import test from "node:test";
import assert from "node:assert/strict";

import { clientIpFromHeaders } from "./client-ip";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("derrière Cloudflare, la vraie IP vient de CF-Connecting-IP", () => {
  // Valeurs relevées en prod le 02/12/2026 : XFF = nœud Cloudflare.
  assert.equal(clientIpFromHeaders(h({ "x-forwarded-for": "172.69.112.194", "cf-connecting-ip": "41.207.10.5" })), "41.207.10.5");
  assert.equal(clientIpFromHeaders(h({ "x-forwarded-for": "197.234.242.106", "cf-connecting-ip": "2c0f:f0f8::1" })), "2c0f:f0f8::1");
});

test("CF-Connecting-IP usurpé hors Cloudflare est ignoré", () => {
  assert.equal(clientIpFromHeaders(h({ "x-forwarded-for": "41.207.10.5", "cf-connecting-ip": "1.2.3.4" })), "41.207.10.5");
  assert.equal(clientIpFromHeaders(h({ "x-forwarded-for": "172.69.112.194", "cf-connecting-ip": "pas-une-ip" })), "172.69.112.194");
});

test("sans en-tête : x-real-ip puis unknown", () => {
  assert.equal(clientIpFromHeaders(h({ "x-real-ip": "10.0.0.9" })), "10.0.0.9");
  assert.equal(clientIpFromHeaders(h({})), "unknown");
});
