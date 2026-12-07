import { test } from "node:test";
import assert from "node:assert/strict";
import { PREPARED_TTL_MS, forgetPrepared, getPrepared, preparedKey, setPrepared } from "./wave-prepare-cache";

const base = { orgId: "o", routerId: "r", mac: "aa:bb", packageId: "p", priceCents: 1000, method: "wave" };
const value = { orderId: "c1", checkoutUrl: "https://pay.wave.com/c/x", fallbackUrl: null, action: null };

test("même téléphone / forfait / moyen : le lien préparé est réutilisé", () => {
  const k = preparedKey(base);
  setPrepared(k, value, 1000);
  assert.equal(getPrepared(k, 1000 + 60_000)?.orderId, "c1");
  assert.equal(preparedKey({ ...base, mac: "AA:BB" }), k, "MAC insensible à la casse");
  forgetPrepared(k);
  assert.equal(getPrepared(k, 1000), null);
});

test("autre forfait ou autre moyen : pas de réutilisation", () => {
  assert.notEqual(preparedKey(base), preparedKey({ ...base, packageId: "p2" }));
  assert.notEqual(preparedKey(base), preparedKey({ ...base, method: "orange_money" }));
});

test("au-delà de la durée de vie : on prépare un nouveau lien", () => {
  const k = preparedKey({ ...base, mac: "cc" });
  setPrepared(k, value, 0);
  assert.equal(getPrepared(k, PREPARED_TTL_MS + 1), null);
});
