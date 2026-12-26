// Client FeexPay v2 (https://docs.feexpay.me/?version=v2) au niveau ORG, pour le
// PORTAIL CAPTIF. L'identifiant de la boutique va dans la colonne merchantId, la
// clé API (fp_…) est chiffrée. Retraits : payout-providers.ts. Module serveur.
//
// API REST et non le SDK JavaScript : celui-ci expose la clé API dans la page.
//
// POST /transactions/public/requesttopay/<réseau> : `payment_url` = page de
// l'opérateur (Wave, Orange, Djamo) ; absente = demande envoyée sur le téléphone
// (MTN, Moov). Notre id de commande voyage dans `callback_info`.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/mikrotik/crypto";
import { countryForIntlPhone } from "@/lib/intl/countries";

export type OrgFeexpayCreds = { shop: string; apiKey: string };

export function feexpayBase(): string {
  return (process.env.FEEXPAY_BASE_URL || "https://api-v2.feexpay.me/api").replace(/\/+$/, "");
}

async function activeRow(orgId: string) {
  const [row] = await getDb()
    .select()
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, orgId),
        eq(paymentGateways.provider, "feexpay"),
        eq(paymentGateways.enabled, true),
      ),
    )
    .limit(1);
  return row;
}

function decrypted(enc: string | null | undefined): string | null {
  if (!enc) return null;
  try {
    return decryptSecret(enc).trim() || null;
  } catch {
    return null;
  }
}

/** Boutique et clé FeexPay ACTIVÉES d'une org (les deux sont exigées). */
export async function getOrgFeexpayCreds(orgId: string): Promise<OrgFeexpayCreds | null> {
  const row = await activeRow(orgId);
  const shop = row?.merchantId?.trim();
  const apiKey = decrypted(row?.apiKeyEncrypted);
  return shop && apiKey ? { shop, apiKey } : null;
}

/** Secret du webhook (fxp_whsec_…) : `configured` sans `secret` = illisible, à refuser. */
export async function getOrgFeexpayWebhookSecret(orgId: string): Promise<{ configured: boolean; secret: string | null }> {
  const enc = (await activeRow(orgId))?.webhookSecretV4Encrypted;
  return { configured: Boolean(enc), secret: decrypted(enc) };
}

// Réseaux documentés, par pays du numéro du client puis moyen du portail.
const NETWORKS: Record<string, Record<string, string>> = {
  CI: { wave: "wave_ci", orange_money: "orange_ci", mtn_money: "mtn_ci", moov_money: "moov_ci", djamo: "djamo_ci" },
  SN: { wave: "wave_sn", orange_money: "orange_sn" },
  BF: { wave: "wave_bf", orange_money: "orange_bf", moov_money: "moov_bf" },
  BJ: { mtn_money: "mtn", moov_money: "moov" },
  TG: { moov_money: "moov_tg" },
  CG: { mtn_money: "mtn_cg" },
};

/** Réseau FeexPay d'un moyen du portail pour ce numéro, ou null. Pure (testée). */
export function feexpayNetwork(method: string, phone: string): string | null {
  const iso2 = countryForIntlPhone(phone.replace(/\D/g, "").replace(/^00/, ""))?.iso2 ?? "CI";
  return NETWORKS[iso2]?.[method] ?? null;
}

/** Description acceptée par FeexPay : sans caractère spécial, 40 au plus. Pure (testée). */
export function feexpayDescription(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
}

type Reply = { httpStatus: number; json: Record<string, unknown> | null };

async function call(creds: OrgFeexpayCreds, path: string, init: RequestInit, f: typeof fetch): Promise<Reply> {
  try {
    const res = await f(`${feexpayBase()}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: "application/json", ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    return { httpStatus: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { httpStatus: 0, json: null };
  }
}

/** Message d'erreur FeexPay (`message` est parfois un tableau). */
export function feexpayMessage(json: Record<string, unknown> | null): string | null {
  const m = json?.message;
  const s = Array.isArray(m) ? m.join(" ; ") : typeof m === "string" ? m : "";
  return s.trim().slice(0, 200) || null;
}

/** On ne sait pas si FeexPay a pris la demande (coupure, 5xx, même clé encore en
 *  cours). Un réseau en maintenance est un refus net. Pure (testée). */
export function feexpayAmbiguous(httpStatus: number, json: Record<string, unknown> | null): boolean {
  if (json?.code === "NETWORK_UNAVAILABLE") return false;
  return httpStatus === 0 || httpStatus === 409 || httpStatus >= 500 || (httpStatus < 300 && !json?.reference);
}

export type FeexpayChargeInput = {
  orderId: string;
  amountFcfa: number;
  /** Moyen du portail (wave / mtn_money / …). */
  method: string;
  /** Numéro international du client (« +225… »). */
  phone: string;
  description: string;
  otp?: string;
  /** Page où l'opérateur renvoie le client après le paiement. */
  returnUrl: string;
};

export type FeexpayChargeResult =
  | { ok: true; reference: string; checkoutUrl: string | null }
  | {
      ok: false;
      error: string;
      otpRequired?: boolean;
      otp?: { instructions: string; dial: string };
      /** Une demande est peut-être déjà sur le téléphone : ne pas en lancer une autre ailleurs. */
      maybeSent?: boolean;
    };

export async function createFeexpayCharge(
  creds: OrgFeexpayCreds,
  input: FeexpayChargeInput,
  f: typeof fetch = fetch,
): Promise<FeexpayChargeResult> {
  const network = feexpayNetwork(input.method, input.phone);
  if (!network) return { ok: false, error: "Opérateur non pris en charge par FeexPay pour ce numéro." };
  if (network === "orange_bf" && !input.otp) {
    const dial = `#144*4*6*${input.amountFcfa}#`;
    return {
      ok: false,
      error: "Code de paiement requis.",
      otpRequired: true,
      otp: { instructions: `Sur votre téléphone Orange, composez ${dial} pour obtenir votre code de paiement, puis saisissez-le ci-dessous.`, dial },
    };
  }
  const init: RequestInit = {
    method: "POST",
    // Même clé aux deux essais : FeexPay rend la transaction déjà créée.
    headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
    body: JSON.stringify({
      shop: creds.shop,
      amount: input.amountFcfa,
      phoneNumber: input.phone.replace(/\D/g, "").replace(/^00/, ""),
      description: feexpayDescription(input.description),
      callback_info: input.orderId,
      return_url: input.returnUrl,
      cancel_url: input.returnUrl,
      ...(input.otp ? { otp: input.otp } : {}),
    }),
  };
  const path = `/transactions/public/requesttopay/${network}`;
  let r = await call(creds, path, init, f);
  if (feexpayAmbiguous(r.httpStatus, r.json)) {
    await new Promise((ok) => setTimeout(ok, 1000));
    r = await call(creds, path, init, f);
  }

  const reference = typeof r.json?.reference === "string" ? r.json.reference.trim() : "";
  if (r.httpStatus >= 200 && r.httpStatus < 300 && reference) {
    if (feexpayStatus(r.json?.status) === "failed") {
      return { ok: false, error: feexpayReason(r.json) ?? "Paiement refusé par l'opérateur." };
    }
    const url = String(r.json?.payment_url ?? "").trim();
    return { ok: true, reference, checkoutUrl: url.startsWith("https://") ? url : null };
  }
  // Wave, Orange et Djamo : sans le lien, le client ne peut pas être débité.
  const push = !["wave", "orange_money", "djamo"].includes(input.method) || network === "orange_bf";
  if (push && feexpayAmbiguous(r.httpStatus, r.json)) {
    return {
      ok: false,
      maybeSent: true,
      error: "FeexPay ne répond pas. Si une demande arrive sur votre téléphone, validez-la ; sinon réessayez dans une minute.",
    };
  }
  return {
    ok: false,
    error: feexpayMessage(r.json) ?? (r.httpStatus ? `FeexPay a refusé le paiement (${r.httpStatus}).` : "FeexPay injoignable."),
  };
}

export type FeexpayStatus = "pending" | "completed" | "failed" | "unknown";

/** Statut FeexPay → statut du portail. Pure (testée). */
export function feexpayStatus(raw: unknown): FeexpayStatus {
  switch (String(raw ?? "").toUpperCase()) {
    case "SUCCESSFUL":
      return "completed";
    case "FAILED":
      return "failed";
    case "PENDING":
    case "IN PENDING STATE":
      return "pending";
    default:
      return "unknown";
  }
}

/** Motif d'échec lisible (`reason` est un code opérateur). Pure (testée). */
export function feexpayReason(json: Record<string, unknown> | null): string | undefined {
  const reason = String(json?.reason ?? "").trim();
  if (!reason) return undefined;
  return /LOW_BALANCE|INSUFFICIENT/i.test(reason)
    ? "Solde insuffisant ou plafond atteint."
    : `Paiement refusé par l'opérateur (${reason.slice(0, 80)}).`;
}

export type FeexpayStatusResult =
  | { ok: true; status: FeexpayStatus; amount: number; callbackInfo: string; failureReason?: string }
  | { ok: false; error: string };

/** Statut d'un paiement par la référence FeexPay (autorité serveur). */
export async function getFeexpayStatus(
  creds: OrgFeexpayCreds,
  reference: string,
  f: typeof fetch = fetch,
): Promise<FeexpayStatusResult> {
  const r = await call(creds, `/transactions/public/single/status/${encodeURIComponent(reference)}`, { method: "GET" }, f);
  if (r.httpStatus !== 200 || !r.json) {
    return { ok: false, error: r.httpStatus ? `Statut FeexPay indisponible (${r.httpStatus}).` : "FeexPay injoignable." };
  }
  const failureReason = feexpayReason(r.json);
  return {
    ok: true,
    status: feexpayStatus(r.json.status),
    amount: Number(r.json.amount) || 0,
    callbackInfo: String(r.json.callback_info ?? ""),
    ...(failureReason ? { failureReason } : {}),
  };
}

/** Signature HMAC du webhook : HEX(HMAC(secret, "<timestamp>.<delivery>.<corps brut>")). */
export function verifyFeexpaySignature(p: {
  rawBody: string;
  headers: Headers;
  secret: string;
  nowSec?: number;
}): boolean {
  const ts = p.headers.get("x-feexpay-timestamp") ?? "";
  const delivery = p.headers.get("x-feexpay-delivery-id") ?? "";
  const signatures = p.headers.get("x-feexpay-signature") ?? "";
  if (!/^\d+$/.test(ts) || !delivery || !signatures) return false;
  if (Math.abs((p.nowSec ?? Math.floor(Date.now() / 1000)) - Number(ts)) > 300) return false;
  const expected = createHmac("sha256", p.secret).update(`${ts}.${delivery}.${p.rawBody}`).digest();
  // Deux signatures pendant le renouvellement du secret.
  return signatures.split(",").some((part) => {
    const hex = /^v1=([0-9a-f]{64})$/i.exec(part.trim())?.[1];
    return hex ? timingSafeEqual(Buffer.from(hex, "hex"), expected) : false;
  });
}
