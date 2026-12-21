import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createFeexpayCharge,
  feexpayDescription,
  feexpayNetwork,
  getFeexpayStatus,
  verifyFeexpaySignature,
} from "./feexpay";

const creds = { shop: "shop1", apiKey: "fp_x" };
const input = {
  orderId: "order-1",
  amountFcfa: 200,
  method: "wave",
  phone: "+2250700000000",
  description: "Wi-Fi 1 jour",
  returnUrl: "https://safelinkhub.io/portal/success",
};

/** Répond dans l'ordre donné (0 = coupure) et note les requêtes. */
function fake(...replies: [number, unknown][]) {
  const calls: { url: string; key: string | null; body: Record<string, unknown> }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const [status, body] = replies[Math.min(calls.length, replies.length - 1)];
    calls.push({
      url: String(url),
      key: new Headers(init?.headers).get("idempotency-key"),
      body: init?.body ? JSON.parse(String(init.body)) : {},
    });
    if (!status) throw new Error("coupure");
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, calls };
}

test("signature du webhook : exemple de la documentation, altération et rejeu refusés", () => {
  const rawBody = '{"reference":"1e636dff-6b81-499e-bf8b-64b4a07a02a8","status":"SUCCESSFUL","amount":250}';
  const secret = "fxp_whsec_test_9vQ2kXr7LmN4pT8wZ1yB6cD3fH5jK0sA";
  const sig = "v1=eea4da5dab69a92b2daf07af713c0a474b7bcc1fdaf5b4bea38ff22b63300664";
  const headers = (s: string) =>
    new Headers({
      "x-feexpay-timestamp": "1762790400",
      "x-feexpay-delivery-id": "9b2f6c1e-4d7a-4b8e-a1c3-5e6f7a8b9c0d",
      "x-feexpay-signature": s,
    });
  const nowSec = 1762790410;
  assert.equal(verifyFeexpaySignature({ rawBody, headers: headers(sig), secret, nowSec }), true);
  assert.equal(verifyFeexpaySignature({ rawBody, headers: headers(`v1=${"0".repeat(64)}, ${sig}`), secret, nowSec }), true);
  assert.equal(verifyFeexpaySignature({ rawBody: rawBody.replace("250", "9"), headers: headers(sig), secret, nowSec }), false);
  assert.equal(verifyFeexpaySignature({ rawBody, headers: headers(sig), secret, nowSec: nowSec + 600 }), false);
  assert.equal(verifyFeexpaySignature({ rawBody, headers: new Headers(), secret, nowSec }), false);
});

test("réseau selon le pays du numéro ; description sans caractère spécial", () => {
  assert.equal(feexpayNetwork("orange_money", "+2250700000000"), "orange_ci");
  assert.equal(feexpayNetwork("mtn_money", "+2290190000000"), "mtn");
  assert.equal(feexpayNetwork("wave", "+2290190000000"), null);
  assert.equal(feexpayNetwork("card", "+2250700000000"), null);
  const d = feexpayDescription("Forfait « Été » — 1 jour / 200 F & plus encore, très long");
  assert.match(d, /^Forfait Ete 1 jour 200 F/);
  assert.ok(d.length <= 40);
});

test("Wave = lien ; MTN = demande sur le téléphone", async () => {
  const link = fake([200, { reference: "r1", status: "PENDING", payment_url: "https://pay.wave.com/c/x" }]);
  assert.deepEqual(await createFeexpayCharge(creds, input, link.f), {
    ok: true,
    reference: "r1",
    checkoutUrl: "https://pay.wave.com/c/x",
  });
  assert.ok(link.calls[0].url.endsWith("/requesttopay/wave_ci"));
  assert.equal(link.calls[0].body.callback_info, "order-1");
  const push = fake([200, { reference: "r2", status: "PENDING" }]);
  const r = await createFeexpayCharge(creds, { ...input, method: "mtn_money" }, push.f);
  assert.ok(r.ok && r.checkoutUrl === null);
});

test("coupure : même clé au second essai, et jamais de seconde passerelle si le push a pu partir", async () => {
  const back = fake([0, null], [200, { reference: "r3", status: "PENDING" }]);
  assert.ok((await createFeexpayCharge(creds, { ...input, method: "moov_money" }, back.f)).ok);
  assert.ok(back.calls[0].key && back.calls[0].key === back.calls[1].key);

  const dead = fake([500, {}]);
  const push = await createFeexpayCharge(creds, { ...input, method: "mtn_money" }, dead.f);
  assert.ok(!push.ok && push.maybeSent);
  const wave = await createFeexpayCharge(creds, input, fake([500, {}]).f);
  assert.ok(!wave.ok && !wave.maybeSent);
  const down = fake([503, { code: "NETWORK_UNAVAILABLE", message: "Maintenance" }]);
  const refused = await createFeexpayCharge(creds, { ...input, method: "mtn_money" }, down.f);
  assert.ok(!refused.ok && !refused.maybeSent && down.calls.length === 1);
});

test("Orange Burkina : le code est demandé avant tout appel", async () => {
  const none = fake([200, {}]);
  const r = await createFeexpayCharge(creds, { ...input, method: "orange_money", phone: "+22670000000" }, none.f);
  assert.ok(!r.ok && r.otpRequired && r.otp?.dial === "#144*4*6*200#");
  assert.equal(none.calls.length, 0);
});

test("statut : seul SUCCESSFUL vaut payé", async () => {
  const st = async (status: string) => {
    const r = await getFeexpayStatus(creds, "r1", fake([200, { status, amount: 200, callback_info: "order-1" }]).f);
    return r.ok ? r.status : "error";
  };
  assert.equal(await st("SUCCESSFUL"), "completed");
  assert.equal(await st("FAILED"), "failed");
  assert.equal(await st("IN PENDING STATE"), "pending");
  assert.equal(await st("SUCCESS?"), "unknown");
});
