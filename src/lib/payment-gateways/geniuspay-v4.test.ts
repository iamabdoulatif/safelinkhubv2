import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { V4_PORTAL_PROVIDERS, V4_REFUSED_AUTO_PROVIDERS, initiateV4Payment, mapV4Status, parseV4Initiate, verifyV4WebhookSignature } from "./geniuspay-v4";

// Webhook v4 : en-tête « t=<ts>,v1=<hex> », HMAC-SHA256(secret, `${t}.` + corps brut).
const SECRET = "whsec_test_secret";
const BODY = '{"event_type":"transaction.completed","transaction_ref":"abc","new_status":"completed"}';
const sign = (t: number, body = BODY, secret = SECRET) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex")}`;

test("webhook v4 : signature valide acceptée", () => {
  const t = 1_800_000_000;
  assert.equal(
    verifyV4WebhookSignature({ rawBody: BODY, signatureHeader: sign(t), timestampHeader: String(t), secret: SECRET, nowSec: t + 10 }),
    true,
  );
});

test("webhook v4 : corps modifié, mauvais secret, horodatage périmé ou incohérent → refusé", () => {
  const t = 1_800_000_000;
  const base = { signatureHeader: sign(t), timestampHeader: String(t), secret: SECRET, nowSec: t };
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY.replace("completed", "failed") }), false);
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY, secret: "whsec_autre" }), false);
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY, nowSec: t + 301 }), false);
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY, timestampHeader: String(t + 1) }), false);
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY, signatureHeader: null }), false);
  assert.equal(verifyV4WebhookSignature({ ...base, rawBody: BODY, signatureHeader: `t=${t}` }), false);
});

test("deep_link → ouvrir l'app de l'opérateur (page web gardée en repli)", () => {
  const p = parseV4Initiate({
    transaction_id: "tx-1",
    status: "initiated",
    deep_link: "https://app.operateur.example/pay/abc",
    checkout_url: "https://operateur.example/checkout/abc",
  });
  assert.deepEqual(p?.action, { kind: "app", url: "https://app.operateur.example/pay/abc" });
  assert.equal(p?.checkoutUrl, "https://operateur.example/checkout/abc");
});

test("awaiting_otp (Orange) → saisie du code, même si un lien est présent", () => {
  const p = parseV4Initiate({ transaction_id: "tx-2", status: "awaiting_otp", otp_required: true, deep_link: "x://y" });
  assert.equal(p?.action.kind, "otp");
  assert.match((p?.action as { instructions: string }).instructions, /\*144\*82#/);
  const custom = parseV4Initiate({ transaction_id: "tx-2", otp_required: true, otp_instructions: "Faites ceci" });
  assert.deepEqual(custom?.action, { kind: "otp", instructions: "Faites ceci" });
});

test("ni lien ni OTP → push (code PIN sur le téléphone)", () => {
  assert.deepEqual(parseV4Initiate({ transaction_id: "tx-3", status: "processing" })?.action, { kind: "push" });
});

test("checkout_url seul → page de l'opérateur ; réponse enveloppée dans data acceptée", () => {
  const p = parseV4Initiate({ data: { transaction_id: "tx-4", checkout_url: "https://pay.example/c/1" } });
  assert.deepEqual(p?.action, { kind: "redirect", url: "https://pay.example/c/1" });
});

test("réponse sans identifiant → null", () => {
  assert.equal(parseV4Initiate({ status: "initiated" }), null);
});

test("statuts v4 → statuts du portail", () => {
  assert.equal(mapV4Status("completed"), "completed");
  for (const s of ["pending", "pending_checkout", "initiated", "awaiting_otp", "processing"]) {
    assert.equal(mapV4Status(s), "pending", s);
  }
  for (const s of ["failed", "cancelled", "expired", "refunded"]) assert.equal(mapV4Status(s), "failed", s);
  assert.equal(mapV4Status("disputed"), "unknown");
});

test("initiate : Bearer, mode direct, téléphone international, clé d'idempotence", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ transaction_id: "tx-5", status: "initiated" }), { status: 201 });
  }) as unknown as typeof fetch;

  const r = await initiateV4Payment(
    "sk_live_test",
    { reference: "order-1", amountFcfa: 500, countryCode: "CI", method: "mtn_money", phone: "225 05 01 02 03 04" },
    fakeFetch,
  );
  assert.equal(r.ok, true);
  assert.ok(seen);
  const { url, init } = seen as { url: string; init: RequestInit };
  assert.equal(url, "https://api.geniuspay.ci/v2/payments/initiate");
  assert.equal((init.headers as Record<string, string>).Authorization, "Bearer sk_live_test");
  const body = JSON.parse(String(init.body));
  assert.equal(body.payment_method, "mtn_money");
  assert.equal(body.customer_phone, "+2250501020304");
  assert.equal(body.amount, 500);
  assert.equal(body.currency, "XOF");
  assert.ok(body.idempotency_key);
  assert.equal(body.purpose, undefined); // encaissement normal par défaut
});

test("initiate : purpose payout transmis quand l'org l'a choisi", async () => {
  let body: Record<string, unknown> = {};
  const fakeFetch = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ transaction_id: "tx-6", status: "initiated" }), { status: 201 });
  }) as unknown as typeof fetch;
  const r = await initiateV4Payment(
    "sk_live_test",
    { reference: "o", amountFcfa: 500, countryCode: "CI", method: "orange_money", phone: "+2250700000000", purpose: "payout" },
    fakeFetch,
  );
  assert.equal(r.ok, true);
  assert.equal(body.purpose, "payout");
});

test("initiate : erreur API remontée lisiblement", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify({ error: "The provided API key is invalid." }), { status: 401 })) as unknown as typeof fetch;
  const r = await initiateV4Payment(
    "sk_live_bad",
    { reference: "o", amountFcfa: 500, countryCode: "CI", method: "orange_money", phone: "+2250700000000" },
    fakeFetch,
  );
  assert.deepEqual(r, { ok: false, error: "The provided API key is invalid." });
});

test("solde v4 : mode live seul, wallets jamais additionnés", async () => {
  const { parseV4Balance } = await import("./geniuspay-v4");
  const json = {
    totals: [
      { currency: "XOF", mode: "sandbox", balance: 999, available_balance: 999, pending_balance: 0, reserved_balance: 0 },
      { currency: "XOF", mode: "live", balance: 1500, available_balance: 1000, pending_balance: 300, reserved_balance: 200 },
    ],
    wallets: [
      { type: "payout", mode: "sandbox", balance: 7 },
      { type: "collected", mode: "live", balance: 1200 },
      { type: "payout", mode: "live", balance: 250 },
      { type: "available", mode: "live", balance: 0 },
    ],
  };
  assert.deepEqual(parseV4Balance(json), { available: 0, collected: 1200, pending: 300, payoutWallet: 250, currency: "XOF" }, "un wallet par chiffre, comme sur dash.geniuspay.ci");
  assert.equal(parseV4Balance({ totals: [{ mode: "sandbox", balance: 1 }] }), null, "jamais de chiffres sandbox affichés comme réels");
});

test("PawaPay (MTN) → push même avec une page d'attente : le portail ouvre l'app MoMo", () => {
  const p = parseV4Initiate({ transaction_id: "tx-6", provider: "pawapay", checkout_url: "https://paywith.pawapay.io/x" });
  assert.deepEqual(p?.action, { kind: "push" });
  assert.equal(p?.checkoutUrl, "https://paywith.pawapay.io/x");
});

test("PAL (Moov) → push aussi ; jamais Paystack dans les prestataires forcés", () => {
  assert.deepEqual(parseV4Initiate({ transaction_id: "tx-7", provider: "pal", checkout_url: "https://pal.example/x" })?.action, { kind: "push" });
  assert.deepEqual(V4_PORTAL_PROVIDERS, {
    mtn_money: ["pawapay", "pal"],
    moov_money: ["pal"],
  });
  assert.ok(!Object.values(V4_PORTAL_PROVIDERS).flat().includes("paystack"));
  // Jamais la page PaiementPro à remplir : notre serveur envoie la demande.
  assert.ok(!Object.values(V4_PORTAL_PROVIDERS).flat().includes("paiementpro"));
});

test("Orange : jamais de prestataire forcé (rail vide → débité sans confirmation) ; Paystack auto refusé", () => {
  assert.equal(V4_PORTAL_PROVIDERS.orange_money, undefined);
  assert.ok(V4_REFUSED_AUTO_PROVIDERS.has("paystack"));
  assert.equal(parseV4Initiate({ transaction_id: "tx-8", provider: "orange_money", checkout_url: "https://mpayment.orange-money.com/ci/mpayment/abstract/x" })?.provider, "orange_money");
});
