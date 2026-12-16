import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collectionStatus,
  createSebpayCharge,
  getSebpayStatus,
  parseSebpayReference,
  sebpayOperator,
  sessionStatus,
} from "./sebpay";

const ORDER = "0f3c1a52-7b1e-4c7a-9d3e-2a6b8c4d5e6f";
const creds = { publicKey: "pk_live_x", secretKey: "sk_live_x" };
const input = {
  orderId: ORDER,
  amountFcfa: 500,
  method: "wave",
  phone: "+2250700000000",
  description: "Forfait 04-JOURS — WiFi",
  returnUrl: "https://safelinkhub.io/portal/paid",
  callbackUrl: "https://safelinkhub.io/api/payments/sebpay/webhook?org=o",
};

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> | null };

/** Faux SebPay : répond dans l'ordre, garde les appels. */
function fake(...replies: [number, unknown][]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    const [status, json] = replies[calls.length - 1];
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("seuls Wave, Orange, MTN et Moov passent par SebPay", () => {
  assert.equal(sebpayOperator("orange_money"), "orange");
  assert.equal(sebpayOperator("card"), null);
  assert.equal(sebpayOperator("djamo"), null);
});

test("collecte directe : deux clés, numéro sans +, lien de l'opérateur rendu", async () => {
  const { f, calls } = fake([200, { success: true, data: { status: "pending", provider_link: "https://pay.wave.com/c/x" } }]);
  const r = await createSebpayCharge(creds, input, f);
  assert.ok(r.ok);
  assert.equal(r.checkoutUrl, "https://pay.wave.com/c/x");
  assert.deepEqual(parseSebpayReference(r.reference), { orderId: ORDER, hosted: false });
  assert.match(calls[0].url, /\/collections$/);
  assert.equal(calls[0].headers["X-Public-Key"], "pk_live_x");
  assert.equal(calls[0].headers["X-Secret-Key"], "sk_live_x");
  assert.equal(calls[0].body?.phone, "2250700000000");
  assert.equal(calls[0].body?.country, "CI");
  assert.equal(calls[0].body?.operator, "wave");
  assert.equal(calls[0].body?.external_reference, r.reference);
});

test("MTN/Moov : pas de lien = demande sur le téléphone", async () => {
  const { f } = fake([200, { success: true, data: { status: "pending", provider_link: null } }]);
  const r = await createSebpayCharge(creds, { ...input, method: "mtn_money" }, f);
  assert.ok(r.ok);
  assert.equal(r.checkoutUrl, null);
});

test("compte sans API directe → page de paiement SebPay", async () => {
  const { f, calls } = fake(
    [403, { success: false, message: "x", errors: { code: "DIRECT_API_NOT_AUTHORIZED" } }],
    [201, { success: true, data: { id: "1", checkout_url: "https://app.sebpay.africa/checkout/1" } }],
  );
  const r = await createSebpayCharge(creds, input, f);
  assert.ok(r.ok);
  assert.equal(r.checkoutUrl, "https://app.sebpay.africa/checkout/1");
  assert.deepEqual(parseSebpayReference(r.reference), { orderId: ORDER, hosted: true });
  assert.match(calls[1].url, /\/checkout\/sessions$/);
  assert.equal(calls[1].body?.customer_phone, "+2250700000000");
});

test("refus de l'opérateur : motif rendu, jamais de page de repli", async () => {
  const { f, calls } = fake([400, { success: false, message: "Solde insuffisant", errors: { code: "PAYMENT_DECLINED" } }]);
  const r = await createSebpayCharge(creds, input, f);
  assert.deepEqual(r, { ok: false, error: "Solde insuffisant" });
  assert.equal(calls.length, 1);
});

test("code pré-paiement réclamé → otpRequired", async () => {
  const { f } = fake([422, { success: false, message: "OTP", errors: { code: "OTP_REQUIRED" } }]);
  const r = await createSebpayCharge(creds, { ...input, method: "orange_money" }, f);
  assert.equal(!r.ok && r.otpRequired, true);
});

test("seul « approved » vaut payé ; une collecte faite avec la clé publique seule ne vaut rien", () => {
  assert.equal(collectionStatus({ status: "approved", created_with: "secret_key" }), "completed");
  assert.equal(collectionStatus({ status: "approved", created_with: "public_key" }), "unknown");
  assert.equal(collectionStatus({ status: "rejected" }), "failed");
  assert.equal(collectionStatus({ status: "pending" }), "pending");
  assert.equal(collectionStatus({}), "unknown");
});

test("page de paiement : une tentative refusée ne la ferme pas, l'expiration si", () => {
  assert.equal(sessionStatus({ status: "open", transaction_status: "rejected" }), "pending");
  assert.equal(sessionStatus({ status: "open", transaction_status: null }), "pending");
  assert.equal(sessionStatus({ status: "completed", transaction_status: "approved" }), "completed");
  assert.equal(sessionStatus({ status: "expired", transaction_status: "pending" }), "pending");
  assert.equal(sessionStatus({ status: "expired", transaction_status: "rejected" }), "failed");
  assert.equal(sessionStatus({}), "unknown");
});

test("le statut se relit au bon endroit selon notre référence", async () => {
  const c = fake([200, { success: true, data: { status: "approved", created_with: "secret_key" } }]);
  assert.deepEqual(await getSebpayStatus(creds, `${ORDER}-c-abc1`, c.f), { ok: true, status: "completed" });
  assert.match(c.calls[0].url, /\/collections\//);
  const s = fake([200, { success: true, data: { status: "open", transaction_status: "pending" } }]);
  assert.deepEqual(await getSebpayStatus(creds, `${ORDER}-s-abc1`, s.f), { ok: true, status: "pending" });
  assert.match(s.calls[0].url, /\/checkout\/sessions\//);
});

test("référence étrangère refusée", () => {
  assert.equal(parseSebpayReference("ORDER-789"), null);
  assert.equal(parseSebpayReference(`${ORDER}-x-abc`), null);
  assert.equal(parseSebpayReference(`${ORDER}-c-abc/../..`), null);
});
