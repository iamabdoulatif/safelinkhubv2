// Client SebPay (https://app.sebpay.africa/fr/docs) au niveau ORG, pour le
// PORTAIL CAPTIF. Deux clés : publique (pk_live_…, colonne merchantId) et
// secrète (sk_live_…, chiffrée). Comme SasPay, on ne fait PAS confiance au
// webhook : le statut est relu chez SebPay. Module serveur uniquement.
//
// Deux façons d'encaisser, essayées dans cet ordre :
//   1. Collecte directe, POST /collections : `provider_link` = page de
//      l'opérateur (Wave, Orange) ; null = demande envoyée sur le téléphone
//      (MTN, Moov). SebPay doit l'autoriser sur le compte, sinon
//      403 DIRECT_API_NOT_AUTHORIZED.
//   2. Page de paiement SebPay, POST /checkout/sessions : sans autorisation,
//      mais le client y rechoisit son opérateur et son numéro.
//
// La référence stockée dans `portalOrders.paymentReference` est la NÔTRE
// (external_reference) : « <id de commande>-c-… » (collecte) ou « -s-… » (page).
// Elle suffit à relire le statut ET à retrouver la commande depuis un webhook,
// même si la réponse de création s'est perdue en route.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/mikrotik/crypto";
import { countryForIntlPhone } from "@/lib/intl/countries";

export type OrgSebpayCreds = { publicKey: string; secretKey: string };

function baseUrl(): string {
  return (process.env.SEBPAY_BASE_URL || "https://newapi.sebpay.bj/api/v1").replace(/\/+$/, "");
}

/** Clés SebPay ACTIVÉES d'une org (les deux sont exigées). */
export async function getOrgSebpayCreds(orgId: string): Promise<OrgSebpayCreds | null> {
  const [row] = await getDb()
    .select()
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, orgId),
        eq(paymentGateways.provider, "sebpay"),
        eq(paymentGateways.enabled, true),
      ),
    )
    .limit(1);
  const publicKey = row?.merchantId?.trim();
  if (!publicKey || !row?.apiKeyEncrypted) return null;
  try {
    const secretKey = decryptSecret(row.apiKeyEncrypted).trim();
    return secretKey ? { publicKey, secretKey } : null;
  } catch {
    return null;
  }
}

// Codes lus sur GET /p/operators?country=CI le 10/12/2026 ; les mêmes codes
// servent dans les autres pays (MTN Bénin, Orange Sénégal…).
const OPERATORS: Record<string, string> = {
  wave: "wave",
  orange_money: "orange",
  mtn_money: "mtn",
  moov_money: "moov",
};

/** Code opérateur SebPay d'un moyen du portail, ou null (carte, Djamo…). */
export function sebpayOperator(method: string): string | null {
  return OPERATORS[method] ?? null;
}

/** Consigne si SebPay réclame un code pré-paiement (422 OTP_REQUIRED) : aucun
 *  opérateur ivoirien au 10/12/2026, donc jamais demandé d'avance. */
export const SEBPAY_OTP = {
  instructions:
    "Sur votre téléphone, composez #144*82# puis choisissez l'option 2 pour obtenir votre code de paiement, puis saisissez-le ci-dessous.",
  dial: "#144*82#",
};

const REFERENCE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([cs])-[0-9a-z]+$/;

/** Id de commande et nature (collecte / page) portés par notre référence. */
export function parseSebpayReference(ref: string): { orderId: string; hosted: boolean } | null {
  const m = REFERENCE.exec(ref);
  return m ? { orderId: m[1], hosted: m[2] === "s" } : null;
}

/** Référence neuve à chaque essai : une référence refusée reste prise chez SebPay. */
function newReference(orderId: string, kind: "c" | "s"): string {
  return `${orderId}-${kind}-${Date.now().toString(36)}`;
}

export type SebpayStatus = "pending" | "completed" | "failed" | "unknown";

/** Statut d'une collecte (GET /collections). Pure (testée). */
export function collectionStatus(d: { status?: unknown; created_with?: unknown }): SebpayStatus {
  // Créée avec la clé publique seule (visible de tous) : montant non fiable,
  // et ce n'est pas nous — nos collectes partent toujours avec les deux clés.
  if (d.created_with === "public_key") return "unknown";
  if (d.status === "approved") return "completed";
  if (d.status === "rejected") return "failed";
  return d.status === "pending" ? "pending" : "unknown";
}

/**
 * Statut d'une page de paiement (GET /checkout/sessions). Pure (testée). Une
 * tentative refusée ne ferme PAS la page (le client peut réessayer) : seule une
 * page expirée sans paiement en cours est perdue.
 */
export function sessionStatus(d: { status?: unknown; transaction_status?: unknown }): SebpayStatus {
  if (d.transaction_status === "approved" || d.status === "completed") return "completed";
  if (d.status === "expired" && d.transaction_status !== "pending") return "failed";
  return d.status === "open" || d.status === "expired" ? "pending" : "unknown";
}

type Reply = { ok: boolean; httpStatus: number; code: string; message: string; data: Record<string, unknown> };

/** Appel SebPay. Lève si le réseau ne répond pas. */
async function call(
  creds: OrgSebpayCreds,
  path: string,
  body: Record<string, unknown> | null,
  f: typeof fetch,
): Promise<Reply> {
  const res = await f(`${baseUrl()}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Public-Key": creds.publicKey,
      "X-Secret-Key": creds.secretKey,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(body ? 20000 : 15000),
  });
  const j = (await res.json().catch(() => null)) as {
    success?: boolean;
    data?: Record<string, unknown> | null;
    message?: unknown;
    errors?: { code?: unknown } | null;
  } | null;
  return {
    ok: res.ok && j?.success === true,
    httpStatus: res.status,
    code: String(j?.errors?.code ?? ""),
    message: String(j?.message ?? "").slice(0, 200),
    data: j?.data ?? {},
  };
}

export type SebpayChargeInput = {
  orderId: string;
  amountFcfa: number;
  /** Moyen du portail (wave / mtn_money / …). */
  method: string;
  /** Numéro international du client (« +225… »). */
  phone: string;
  description: string;
  /** Code pré-paiement, si SebPay l'a réclamé. */
  otp?: string;
  /** Page où SebPay renvoie le client après le paiement. */
  returnUrl: string;
  /** Notre webhook (https public). */
  callbackUrl: string;
};

export type SebpayChargeResult =
  | { ok: true; reference: string; checkoutUrl: string | null }
  | { ok: false; error: string; otpRequired?: boolean };

/** Lien https renvoyé par SebPay, ou null. */
function httpsLink(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s.startsWith("https://") ? s : null;
}

/** Déclenche l'encaissement : collecte directe, sinon page de paiement SebPay. */
export async function createSebpayCharge(
  creds: OrgSebpayCreds,
  input: SebpayChargeInput,
  f: typeof fetch = fetch,
): Promise<SebpayChargeResult> {
  const operator = sebpayOperator(input.method);
  if (!operator) return { ok: false, error: "Opérateur non pris en charge par SebPay." };
  const phone = input.phone.replace(/\D/g, "").replace(/^00/, "");
  const common = { amount: input.amountFcfa, currency: "XOF", callback_url: input.callbackUrl };
  try {
    const reference = newReference(input.orderId, "c");
    const direct = await call(
      creds,
      "/collections",
      {
        ...common,
        phone,
        operator,
        country: countryForIntlPhone(phone)?.iso2 ?? "CI",
        external_reference: reference,
        return_url: input.returnUrl,
        customer_name: "Client WiFi",
        ...(input.otp ? { otp_code: input.otp } : {}),
      },
      f,
    );
    if (direct.ok) {
      if (direct.data.status === "rejected") return { ok: false, error: direct.message || "Paiement refusé." };
      return { ok: true, reference, checkoutUrl: httpsLink(direct.data.provider_link) };
    }
    if (direct.code === "OTP_REQUIRED") return { ok: false, error: direct.message, otpRequired: true };
    if (direct.code !== "DIRECT_API_NOT_AUTHORIZED") {
      return { ok: false, error: direct.message || `SebPay a refusé le paiement (${direct.httpStatus}).` };
    }

    const hostedReference = newReference(input.orderId, "s");
    const session = await call(
      creds,
      "/checkout/sessions",
      {
        ...common,
        external_reference: hostedReference,
        redirect_url: input.returnUrl,
        description: input.description.slice(0, 255),
        customer_phone: `+${phone}`,
      },
      f,
    );
    const checkoutUrl = httpsLink(session.data.checkout_url);
    if (!session.ok || !checkoutUrl) {
      return { ok: false, error: session.message || `SebPay a refusé le paiement (${session.httpStatus}).` };
    }
    return { ok: true, reference: hostedReference, checkoutUrl };
  } catch {
    return { ok: false, error: "SebPay injoignable." };
  }
}

export type SebpayStatusResult = { ok: true; status: SebpayStatus } | { ok: false; error: string };

/** Statut d'un paiement par NOTRE référence (autorité serveur). */
export async function getSebpayStatus(
  creds: OrgSebpayCreds,
  reference: string,
  f: typeof fetch = fetch,
): Promise<SebpayStatusResult> {
  const hosted = parseSebpayReference(reference)?.hosted ?? false;
  try {
    const r = await call(creds, `${hosted ? "/checkout/sessions" : "/collections"}/${encodeURIComponent(reference)}`, null, f);
    if (!r.ok) return { ok: false, error: `Statut SebPay indisponible (${r.httpStatus}).` };
    return { ok: true, status: hosted ? sessionStatus(r.data) : collectionStatus(r.data) };
  } catch {
    return { ok: false, error: "SebPay injoignable." };
  }
}
