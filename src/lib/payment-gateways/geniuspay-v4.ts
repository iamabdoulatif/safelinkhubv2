// Client GeniusPay v4 (https://api.geniuspay.ci/v2 — doc : docs.geniuspay.ci).
// Utilisé par le PORTAIL CAPTIF pour Orange Money / MTN MoMo / Moov Money : en
// mode direct (payment_method), la v4 renvoie l'ACTION à faire côté client —
// `deep_link` (ouvrir l'app de l'opérateur, comme le lien universel Wave),
// `otp_required` (Orange : code généré par *144*82#, transmis par /otp) ou rien
// (push USSD : le client valide avec son code PIN sur le téléphone). La v1
// (geniuspay-org.ts) ne renvoie qu'une URL de page web.
//
// Confirmation : webhook v4 signé (route /api/payments/geniuspay/v4/webhook,
// URL + secret saisis par l'org) quand configuré ; sinon, et en filet, sondage
// /status et réconciliation (*/2 min).
//
// Auth : `Authorization: Bearer sk_…` d'une APPLICATION dash.geniuspay.ci —
// distincte de la paire v1 (pk/sk) que la v4 rejette (vérifié en prod le
// 05/12/2026 : 401 « The provided API key is invalid »).

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/mikrotik/crypto";

const BASE_URL = "https://api.geniuspay.ci/v2";

/** Rails que le portail encaisse en v4 (Wave reste en v1 : son lien universel marche). */
// djamo : route directe GeniusPay → deep_link universel p.djamo.com (app Djamo),
// vérifié par une charge test de 200 F le 06/12/2026.
export const V4_PORTAL_METHODS = new Set(["orange_money", "mtn_money", "moov_money", "djamo"]);

/** Prestataires FORCÉS par opérateur au portail captif, essayés DANS L'ORDRE :
 *  le suivant prend le relais si le précédent refuse (bascule automatique),
 *  puis SasPay (route /pay). Pas Paystack ici (MTN « unable to process
 *  transaction », 08/12/2026) : la route /pay l'essaie AVANT cette liste, pour
 *  MTN seulement, à la demande de l'exploitant (02/01/2027). PawaPay / PAL envoient la
 *  demande au téléphone → le portail ouvre l'app ; PaiementPro = sa page ;
 *  Orange Money Direct = page mpayment (lien d'app Max it).
 *  Relevé le 08/12/2026 (10 h) : PawaPay répond 403 REJECTED à TOUT (MTN,
 *  Orange, numéros tests), PAL 400 — à faire activer chez GeniusPay. */
export const V4_PORTAL_PROVIDERS: Record<string, string[]> = {
  // Pas "paiementpro" ici : la v4 ne donne que sa PAGE à remplir (numéro à
  // retaper, 02/01/2027). Notre serveur l'a déjà essayé sans page avant la v4.
  mtn_money: ["pawapay", "pal"],
  moov_money: ["pal"],
  // Orange : PAS de prestataire forcé. `provider: "orange_money"` laisse le
  // rail VIDE côté GeniusPay → le client est débité mais la transaction reste
  // « initiated » puis expire (« pool credit failed: rail … required »), relevé
  // le 08/12/2026. Le choix auto donne le même Orange Money Direct (même page
  // Max it) avec le rail rempli.
};

/** Choix auto de GeniusPay refusé au portail (route /pay → repli SasPay). */
export const V4_REFUSED_AUTO_PROVIDERS = new Set(["paystack"]);

/** Prestataires qui poussent la demande sur le téléphone (exigent le numéro). */
const PUSH_PROVIDERS = new Set(["pawapay", "pal"]);

/** Clé v4 (Bearer) de l'org si GeniusPay est activé et la clé renseignée, sinon null. */
export async function getOrgGeniusV4Key(orgId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ enc: paymentGateways.apiKeyV4Encrypted })
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, orgId),
        eq(paymentGateways.provider, "genius_pay"),
        eq(paymentGateways.enabled, true),
      ),
    )
    .limit(1);
  if (!row?.enc) return null;
  try {
    return decryptSecret(row.enc);
  } catch {
    return null;
  }
}

/** L'org a choisi de verser ses ventes portail v4 dans son wallet payout. */
export async function getOrgSalesToPayout(orgId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ on: paymentGateways.salesToPayoutWallet })
    .from(paymentGateways)
    .where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.provider, "genius_pay")))
    .limit(1);
  return row?.on === true;
}

/** Secret whsec_ du webhook v4 de l'org (GeniusPay activé), sinon null. */
export async function getOrgGeniusV4WebhookSecret(orgId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ enc: paymentGateways.webhookSecretV4Encrypted })
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, orgId),
        eq(paymentGateways.provider, "genius_pay"),
        eq(paymentGateways.enabled, true),
      ),
    )
    .limit(1);
  if (!row?.enc) return null;
  try {
    return decryptSecret(row.enc);
  } catch {
    return null;
  }
}

/**
 * Signature d'un webhook v4 (doc « Vérifier la signature ») : en-tête
 * `X-GeniusPay-Signature: t=<ts>,v1=<hex>`, `t` = X-GeniusPay-Timestamp, de
 * moins de 5 min ; v1 = HMAC-SHA256(secret, `${t}.` + corps BRUT) en hex.
 * Pure (testée).
 */
export function verifyV4WebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  secret: string;
  nowSec?: number;
  toleranceSec?: number;
}): boolean {
  const { rawBody, signatureHeader, timestampHeader, secret } = params;
  if (!signatureHeader || !timestampHeader || !secret) return false;
  const parts = new Map(
    signatureHeader.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()] as const;
    }),
  );
  const t = parts.get("t");
  const v1 = parts.get("v1");
  if (!t || !v1 || t !== timestampHeader.trim()) return false;
  const ts = Number(t);
  if (!Number.isFinite(ts)) return false;
  const now = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > (params.toleranceSec ?? 300)) return false;
  const expected = createHmac("sha256", secret).update(`${t}.`).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(v1, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Ce que le client doit faire pour valider le paiement. */
export type V4NextAction =
  | { kind: "app"; url: string } // deep_link : ouvrir l'app de l'opérateur
  | { kind: "otp"; instructions: string } // saisir le code généré sur le téléphone
  | { kind: "redirect"; url: string } // page de l'opérateur (checkout_url)
  | { kind: "push" }; // rien à ouvrir : demande de code PIN reçue sur le téléphone

export type V4Initiated = {
  transactionId: string;
  status: string;
  action: V4NextAction;
  /** Page web de repli (checkout_url), si fournie en plus du deep_link. */
  checkoutUrl: string | null;
  /** Prestataire retenu par GeniusPay (ex. "orange_money", "paystack"). */
  provider: string | null;
};

const DEFAULT_OTP_INSTRUCTIONS =
  "Composez *144*82# sur votre téléphone Orange pour obtenir un code de paiement, puis saisissez-le ici.";

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Réponse JSON de la v4 → action client. Pure (testée). */
export function parseV4Initiate(json: Record<string, unknown>): V4Initiated | null {
  const d = (json.data && typeof json.data === "object" ? json.data : json) as Record<string, unknown>;
  const transactionId = str(d.transaction_id) ?? str(d.id);
  if (!transactionId) return null;
  const status = (str(d.status) ?? "pending").toLowerCase();
  const deepLink = str(d.deep_link);
  const checkoutUrl = str(d.checkout_url) ?? str(d.payment_url);
  let action: V4NextAction;
  if (d.otp_required === true || status === "awaiting_otp") {
    action = { kind: "otp", instructions: str(d.otp_instructions) ?? DEFAULT_OTP_INSTRUCTIONS };
  } else if (PUSH_PROVIDERS.has(str(d.provider) ?? "")) {
    // PawaPay / PAL : la demande de code PIN part DIRECTEMENT au téléphone ; leur
    // page d'attente reste en repli — le portail affiche la consigne et ouvre l'app.
    action = { kind: "push" };
  } else if (deepLink) {
    action = { kind: "app", url: deepLink };
  } else if (checkoutUrl) {
    action = { kind: "redirect", url: checkoutUrl };
  } else {
    action = { kind: "push" };
  }
  return { transactionId, status, action, checkoutUrl, provider: str(d.provider) };
}

/** Statut v4 → vocabulaire du portail. Pure (testée). */
export function mapV4Status(raw: string): "pending" | "completed" | "failed" | "unknown" {
  const s = raw.toLowerCase();
  if (s === "completed" || s === "succeeded" || s === "success") return "completed";
  if (["pending", "pending_checkout", "initiated", "awaiting_otp", "processing"].includes(s)) return "pending";
  if (["failed", "cancelled", "expired", "refunded", "partially_refunded"].includes(s)) return "failed";
  return "unknown";
}

function errorMessage(json: Record<string, unknown> | null, status: number): string {
  const e = json?.error ?? json?.message;
  if (typeof e === "string" && e.trim()) return e;
  if (e && typeof e === "object") {
    const m = (e as Record<string, unknown>).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return `Erreur GeniusPay v4 (${status}).`;
}

async function call(
  key: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
  fetchImpl: typeof fetch,
): Promise<{ ok: true; json: Record<string, unknown> } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetchImpl(`${BASE_URL}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "GeniusPay injoignable." };
  }
  const text = await res.text().catch(() => "");
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* non-JSON */
  }
  if (!res.ok || !json) return { ok: false, error: errorMessage(json, res.status) };
  return { ok: true, json };
}

export async function initiateV4Payment(
  key: string,
  input: {
    reference: string;
    amountFcfa: number;
    countryCode: string;
    method: string;
    phone: string;
    description?: string;
    successUrl?: string;
    cancelUrl?: string;
    metadata?: Record<string, string>;
    /** "payout" : les fonds alimentent le wallet payout au lieu du solde. */
    purpose?: "payout";
    /** Force le prestataire (ex. "pawapay") au lieu du choix auto de GeniusPay. */
    provider?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payment: V4Initiated } | { ok: false; error: string }> {
  const digits = input.phone.replace(/[^0-9]/g, "");
  const r = await call(
    key,
    "/payments/initiate",
    {
      method: "POST",
      body: {
        reference: input.reference,
        amount: Math.round(input.amountFcfa),
        currency: "XOF",
        country_code: input.countryCode,
        idempotency_key: randomUUID(),
        payment_method: input.method,
        ...(digits ? { customer_phone: `+${digits}` } : {}),
        ...(input.description ? { description: input.description } : {}),
        ...(input.successUrl ? { success_url: input.successUrl } : {}),
        ...(input.cancelUrl ? { cancel_url: input.cancelUrl } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
        ...(input.purpose ? { purpose: input.purpose } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
      },
    },
    fetchImpl,
  );
  if (!r.ok) return r;
  const payment = parseV4Initiate(r.json);
  return payment ? { ok: true, payment } : { ok: false, error: "Réponse GeniusPay v4 incomplète." };
}

export async function submitV4Otp(
  key: string,
  transactionId: string,
  otp: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await call(key, `/payments/${encodeURIComponent(transactionId)}/otp`, { method: "POST", body: { otp } }, fetchImpl);
  return r.ok ? { ok: true } : r;
}

export async function getV4PaymentStatus(
  key: string,
  transactionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; status: "pending" | "completed" | "failed" | "unknown" } | { ok: false; error: string }> {
  const r = await call(key, `/payments/${encodeURIComponent(transactionId)}/status`, { method: "GET" }, fetchImpl);
  if (!r.ok) return r;
  const d = (r.json.data && typeof r.json.data === "object" ? r.json.data : r.json) as Record<string, unknown>;
  return { ok: true, status: mapV4Status(str(d.status) ?? "") };
}

// ── Solde de l'application v4 (lecture seule) ───────────────────────────────
//
// GET /v2/balance (non documenté en détail, forme relevée en prod le 06/12/2026) :
// { totals: [{ currency, mode: "live"|"sandbox", balance, available_balance,
//   pending_balance, reserved_balance }], wallets: [{ type: "available" |
//   "collected" | "cashout" | "payout", mode, balance, … }] }.
// C'est le solde de l'APPLICATION dash.geniuspay.ci, pas celui du compte v1
// (geniuspay.ci/api/v1/merchant/account/balance), qui renvoie d'autres chiffres.
//
// `totals` additionne TOUS les wallets : son « disponible » compte aussi le
// wallet payout, alors que le tableau de bord les sépare (30/12/2026 : 0 F
// disponible sur leur page Cashout, 2 927 F sur leur page Payout, et 2 927 F
// « disponible » chez nous). On montre donc les wallets un par un.

export type V4Balance = {
  /** Page Cashout : wallets « disponible » et « collecté ». Null si absent. */
  available: number | null;
  collected: number | null;
  pending: number;
  /** Page Payout (source des retraits). Null si absent. */
  payoutWallet: number | null;
  currency: string;
};

/** Pure (testée) : ne garde que le mode live. */
export function parseV4Balance(json: Record<string, unknown>): V4Balance | null {
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const live = (rows: unknown) =>
    (Array.isArray(rows) ? rows : []).filter(
      (r): r is Record<string, unknown> => !!r && typeof r === "object" && (r as Record<string, unknown>).mode === "live",
    );
  const total = live(json.totals)[0];
  if (!total) return null;
  const wallet = (type: string) => {
    const w = live(json.wallets).find((x) => x.type === type);
    return w ? num(w.balance) : null;
  };
  return {
    available: wallet("available"),
    collected: wallet("collected"),
    pending: num(total.pending_balance),
    payoutWallet: wallet("payout"),
    currency: str(total.currency) ?? "XOF",
  };
}

export async function getV4Balance(
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; balance: V4Balance } | { ok: false; error: string }> {
  const r = await call(key, "/balance", { method: "GET" }, fetchImpl);
  if (!r.ok) return r;
  const balance = parseV4Balance(r.json);
  return balance ? { ok: true, balance } : { ok: false, error: "Solde GeniusPay v4 illisible." };
}
