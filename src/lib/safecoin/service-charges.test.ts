import test from "node:test";
import assert from "node:assert/strict";
import { vpnPriceScCents } from "./service-charges";

test("convertit les périodes VPN existantes", () => {
  assert.deepEqual(vpnPriceScCents(), {
    monthly: 500,
    quarterly: 1300,
    semiannual: 2700,
    yearly: 5800,
  });
});
