// Stripe et Binance Pay sur le compte PLATEFORME, réservés à l'auto-setup et
// aux accès distants (payeurs hors mobile money). Module serveur uniquement.
//
// Les deux facturent en XOF : Stripe convertit chez la banque du porteur,
// Binance convertit en USDT/USDC au cours du marché.
//
// Comme pour SasPay et SebPay, on ne fait PAS confiance au corps des webhooks :
// il dit seulement QUEL paiement relire chez le fournisseur, avec nos clés.
//
// Docs : https://docs.stripe.com/api/checkout/sessions
//        https://developers.binance.com/docs/binance-pay/api-order-create-v3

import { createHmac, randomBytes } from "node:crypto";
import { INTL_PROVIDERS, type IntlProvider } from "@/lib/billing/international-providers";

const STRIPE_VERSION = "2026-12-16.endive";
const TIMEOUT_MS = 15_000;
/** Durée d'une page Stripe : 1 h, comme le défaut de Binance (Stripe : 24 h sinon). */
const EXPIRY_MS = 60 * 60 * 1000;

/**
 * Clé Stripe, ou null. En production une clé de TEST est ignorée : le numéro de
 * carte 4242… est public, elle débloquerait l'auto-setup gratuitement.
 */
function stripeKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  if (process.env.NODE_ENV === "production" && !/^(sk|rk)_live_/.test(key)) return null;
  return key;
}

function binanceKeys(): { apiKey: string; secret: string } | null {
  const apiKey = process.env.BINANCE_PAY_API_KEY?.trim();
  const secret = process.env.BINANCE_PAY_API_SECRET?.trim();
  return apiKey && secret ? { apiKey, secret } : null;
}

/** Moyens internationaux dont les clés sont posées (boutons affichés). */
export function enabledIntlProviders(): IntlProvider[] {
  const ready: Record<IntlProvider, boolean> = { stripe: Boolean(stripeKey()), binance: Boolean(binanceKeys()) };
  return INTL_PROVIDERS.map((p) => p.id).filter((id) => ready[id]);
}

/** merchantTradeNo Binance : 32 caractères, lettres et chiffres seulement. */
export const toTradeNo = (id: string) => id.replace(/-/g, "");
export const fromTradeNo = (no: string) => no.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** En-têtes signés : HMAC-SHA512 de « horodatage⏎nonce⏎corps⏎ », hexadécimal majuscule. */
export function binanceHeaders(
  keys: { apiKey: string; secret: string },
  body: string,
  timestamp = Date.now(),
  nonce = randomBytes(16).toString("hex"),
): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "BinancePay-Timestamp": String(timestamp),
    "BinancePay-Nonce": nonce,
    "BinancePay-Certificate-SN": keys.apiKey,
    "BinancePay-Signature": createHmac("sha512", keys.secret)
      .update(`${timestamp}\n${nonce}\n${body}\n`)
      .digest("hex")
      .toUpperCase(),
  };
}

async function binanceCall(path: string, payload: unknown) {
  const keys = binanceKeys();
  if (!keys) return { ok: false as const, error: "Binance Pay n'est pas configuré." };
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(`https://bpay.binanceapi.com${path}`, {
      method: "POST",
      headers: binanceHeaders(keys, body),
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => null)) as {
      status?: string;
      code?: string;
      errorMessage?: string;
      data?: Record<string, unknown>;
    } | null;
    if (json?.status === "SUCCESS" && json.data) return { ok: true as const, data: json.data };
    return { ok: false as const, error: json?.errorMessage || `Erreur Binance Pay (${json?.code ?? res.status}).` };
  } catch {
    return { ok: false as const, error: "Binance Pay ne répond pas. Réessayez dans un instant." };
  }
}

async function stripeCall(path: string, form?: { fields: Record<string, string>; idempotencyKey: string }) {
  const key = stripeKey();
  if (!key) return { ok: false as const, error: "Stripe n'est pas configuré." };
  try {
    const res = await fetch(`https://api.stripe.com/v1${path}`, {
      method: form ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        "Stripe-Version": STRIPE_VERSION,
        ...(form ? { "Idempotency-Key": form.idempotencyKey } : {}),
      },
      ...(form ? { body: new URLSearchParams(form.fields) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => null)) as
      | (Record<string, unknown> & { error?: { message?: string } })
      | null;
    if (res.ok && json) return { ok: true as const, data: json as Record<string, unknown> };
    return { ok: false as const, error: json?.error?.message || `Erreur Stripe (${res.status}).` };
  } catch {
    return { ok: false as const, error: "Stripe ne répond pas. Réessayez dans un instant." };
  }
}

/** Binance refuse les caractères spéciaux dans le nom du produit. */
const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/ +/g, " ").trim().slice(0, 200) || "SafeLinkHub";

/** Ouvre une page de paiement. Montant imposé par l'appelant, jamais par le client. */
export async function createIntlCheckout(
  provider: IntlProvider,
  input: {
    id: string;
    amountFcfa: number;
    description: string;
    email: string;
    origin: string;
    /** Présent pour l'auto-setup : le retour rouvre l'installation de ce routeur. */
    routerId?: string;
    cancelUrl: string;
  },
): Promise<{ ok: true; reference: string; paymentUrl: string } | { ok: false; error: string }> {
  const endpoint = `${input.origin}/api/payments/international`;
  const returnUrl = `${endpoint}?id=${input.id}${input.routerId ? `&router=${input.routerId}` : ""}`;

  if (provider === "stripe") {
    const res = await stripeCall("/checkout/sessions", {
      idempotencyKey: input.id,
      fields: {
        mode: "payment",
        client_reference_id: input.id,
        customer_email: input.email,
        "line_items[0][quantity]": "1",
        // XOF n'a pas de centimes chez Stripe : 15000 = 15 000 F.
        "line_items[0][price_data][currency]": "xof",
        "line_items[0][price_data][unit_amount]": String(input.amountFcfa),
        "line_items[0][price_data][product_data][name]": input.description.slice(0, 250),
        expires_at: String(Math.floor((Date.now() + EXPIRY_MS) / 1000)),
        success_url: returnUrl,
        cancel_url: input.cancelUrl,
      },
    });
    if (!res.ok) return res;
    const { id, url } = res.data;
    if (!id || !url) return { ok: false, error: "Réponse Stripe incomplète (pas de lien de paiement)." };
    return { ok: true, reference: String(id), paymentUrl: String(url) };
  }

  const reference = toTradeNo(input.id);
  const name = plain(input.description);
  const res = await binanceCall("/binancepay/openapi/v3/order", {
    env: { terminalType: "WEB" },
    merchantTradeNo: reference,
    fiatAmount: input.amountFcfa,
    fiatCurrency: "XOF",
    description: name,
    // « 02 » = bien virtuel, « Z000 » = autres.
    goodsDetails: [{ goodsType: "02", goodsCategory: "Z000", referenceGoodsId: "safelinkhub", goodsName: name }],
    returnUrl,
    cancelUrl: input.cancelUrl,
    webhookUrl: endpoint,
  });
  if (!res.ok) return res;
  if (!res.data.checkoutUrl) return { ok: false, error: "Réponse Binance incomplète (pas de lien de paiement)." };
  return { ok: true, reference, paymentUrl: String(res.data.checkoutUrl) };
}

export type IntlStatus = "paid" | "pending" | "failed" | "unknown";

/** Statut relu chez le fournisseur. « unknown » = pas de réponse, à relire. */
export async function getIntlPaymentStatus(provider: IntlProvider, reference: string): Promise<IntlStatus> {
  if (provider === "stripe") {
    const res = await stripeCall(`/checkout/sessions/${encodeURIComponent(reference)}`);
    if (!res.ok) return "unknown";
    if (res.data.payment_status === "paid") return "paid";
    return res.data.status === "expired" ? "failed" : "pending";
  }
  const res = await binanceCall("/binancepay/openapi/v2/order/query", { merchantTradeNo: reference });
  if (!res.ok) return "unknown";
  if (res.data.status === "PAID") return "paid";
  return res.data.status === "INITIAL" || res.data.status === "PENDING" ? "pending" : "failed";
}
