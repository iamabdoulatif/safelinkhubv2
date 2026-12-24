import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, test } from "node:test";
import { formatEurFromFcfa } from "../billing/international-providers";
import { settleIntlPayments } from "../billing/international-settlement";
import {
  binanceHeaders,
  createIntlCheckout,
  enabledIntlProviders,
  fromTradeNo,
  getIntlPaymentStatus,
  toTradeNo,
} from "./international";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const env = process.env as Record<string, string | undefined>;
const realFetch = globalThis.fetch;
const initial = { ...env };

/** Faux fournisseur : répond `reply` et garde la dernière requête. */
function provider(reply: unknown, status = 200) {
  const seen: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return Response.json(reply, { status });
  }) as typeof fetch;
  return seen;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["STRIPE_SECRET_KEY", "BINANCE_PAY_API_KEY", "BINANCE_PAY_API_SECRET", "NODE_ENV"]) {
    if (initial[k] === undefined) delete env[k];
    else env[k] = initial[k];
  }
});

const order = {
  id: ID,
  amountFcfa: 15000,
  description: "Auto-Setup Avec container — ÉCOLE",
  email: "client@example.com",
  origin: "https://safelinkhub.io",
  routerId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  cancelUrl: "https://safelinkhub.io/admin",
};

test("un moyen n'apparaît que si ses clés sont posées", () => {
  assert.deepEqual(enabledIntlProviders(), []);
  env.STRIPE_SECRET_KEY = "rk_live_x";
  env.BINANCE_PAY_API_KEY = "a";
  assert.deepEqual(enabledIntlProviders(), ["stripe"]);
  env.BINANCE_PAY_API_SECRET = "b";
  assert.deepEqual(enabledIntlProviders(), ["stripe", "binance"]);
});

test("clé Stripe de test ignorée en production (la carte 4242 débloquerait tout)", () => {
  env.STRIPE_SECRET_KEY = "sk_test_x";
  assert.deepEqual(enabledIntlProviders(), ["stripe"]);
  env.NODE_ENV = "production";
  assert.deepEqual(enabledIntlProviders(), []);
});

test("Stripe : montant en XOF sans centimes, notre identifiant, retour sur le bon routeur", async () => {
  env.STRIPE_SECRET_KEY = "sk_test_x";
  const seen = provider({ id: "cs_1", url: "https://checkout.stripe.com/c/1" });
  assert.deepEqual(await createIntlCheckout("stripe", order), {
    ok: true,
    reference: "cs_1",
    paymentUrl: "https://checkout.stripe.com/c/1",
  });
  const form = seen[0].init.body as URLSearchParams;
  assert.equal(form.get("line_items[0][price_data][currency]"), "xof");
  assert.equal(form.get("line_items[0][price_data][unit_amount]"), "15000");
  assert.equal(form.get("client_reference_id"), ID);
  assert.equal(
    form.get("success_url"),
    `https://safelinkhub.io/api/payments/international?id=${ID}&router=${order.routerId}`,
  );
});

test("Binance : référence de 32 caractères, nom sans caractère spécial, corps signé tel quel", async () => {
  env.BINANCE_PAY_API_KEY = "cle";
  env.BINANCE_PAY_API_SECRET = "secret";
  const seen = provider({ status: "SUCCESS", code: "000000", data: { checkoutUrl: "https://pay.binance.com/1" } });
  const res = await createIntlCheckout("binance", order);
  assert.deepEqual(res, { ok: true, reference: toTradeNo(ID), paymentUrl: "https://pay.binance.com/1" });
  const body = String(seen[0].init.body);
  const sent = JSON.parse(body);
  assert.match(sent.merchantTradeNo, /^[0-9a-f]{32}$/);
  assert.equal(fromTradeNo(sent.merchantTradeNo), ID);
  assert.equal(sent.fiatAmount, 15000);
  assert.equal(sent.fiatCurrency, "XOF");
  assert.equal(sent.goodsDetails[0].goodsName, "Auto Setup Avec container ECOLE");
  const h = seen[0].init.headers as Record<string, string>;
  assert.equal(h["BinancePay-Nonce"].length, 32);
  assert.equal(
    h["BinancePay-Signature"],
    createHmac("sha512", "secret")
      .update(`${h["BinancePay-Timestamp"]}\n${h["BinancePay-Nonce"]}\n${body}\n`)
      .digest("hex")
      .toUpperCase(),
  );
  assert.match(binanceHeaders({ apiKey: "a", secret: "b" }, "{}")["BinancePay-Signature"], /^[0-9A-F]{128}$/);
});

test("statuts : seul un paiement confirmé vaut « paid », une panne ne tranche rien", async () => {
  env.STRIPE_SECRET_KEY = "sk_test_x";
  env.BINANCE_PAY_API_KEY = "a";
  env.BINANCE_PAY_API_SECRET = "b";
  const stripe = async (r: unknown, code = 200) => (provider(r, code), getIntlPaymentStatus("stripe", "cs_1"));
  assert.equal(await stripe({ status: "complete", payment_status: "paid" }), "paid");
  assert.equal(await stripe({ status: "complete", payment_status: "unpaid" }), "pending");
  assert.equal(await stripe({ status: "open", payment_status: "unpaid" }), "pending");
  assert.equal(await stripe({ status: "expired", payment_status: "unpaid" }), "failed");
  assert.equal(await stripe({ error: { message: "x" } }, 500), "unknown");
  const binance = async (status: string) => (provider({ status: "SUCCESS", data: { status } }), getIntlPaymentStatus("binance", "x"));
  assert.equal(await binance("PAID"), "paid");
  assert.equal(await binance("INITIAL"), "pending");
  assert.equal(await binance("EXPIRED"), "failed");
  assert.equal(await binance("REFUNDED"), "failed");
  provider({ status: "FAIL", code: "400002" });
  assert.equal(await getIntlPaymentStatus("binance", "x"), "unknown");
});

test("règlement : approuve le payé, rejette l'expiré, laisse le reste en attente", async () => {
  const log: string[] = [];
  const on = {
    approve: async (ref: string, label: string) => log.push(`ok ${ref} ${label}`),
    reject: async (id: string) => log.push(`non ${id}`),
  };
  const row = (id: string, paymentMethod: string, paymentReference: string | null) => ({ id, paymentMethod, paymentReference });
  const read = (async (_p: string, ref: string) => ref) as unknown as typeof getIntlPaymentStatus;
  assert.equal(await settleIntlPayments([row("1", "stripe", "paid"), row("2", "binance", "failed")], on, read), "paid");
  assert.deepEqual(log, ["ok paid Stripe", "non 2"]);
  assert.equal(await settleIntlPayments([row("3", "stripe", "pending")], on, read), "retry");
  assert.equal(await settleIntlPayments([row("4", "stripe", "unknown")], on, read), "retry");
  assert.equal(await settleIntlPayments([row("5", "stripe", null)], on, read), "retry");
  // Une demande GeniusPay ou manuelle ne passe jamais par ici.
  assert.equal(await settleIntlPayments([row("6", "wave", "paid")], on, read), "none");
  assert.equal(log.length, 2);
});

test("équivalent en euros à la parité fixe", () => {
  assert.equal(formatEurFromFcfa(15000), "22,87 €");
});
