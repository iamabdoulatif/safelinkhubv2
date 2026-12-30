// Client PayDunya (https://developers.paydunya.com/doc/FR/http_json) au niveau
// ORG, pour le PORTAIL CAPTIF : « Paiement avec redirection ». Trois clés, toutes
// chiffrées : privée (apiKey), principale (apiKeyV4), token (webhookSecretV4).
// Module serveur.
//
// On crée une facture limitée au moyen choisi ; le client la paie sur la page
// PayDunya. Créer une facture n'envoie rien au téléphone : une réponse perdue ne
// peut pas débiter le client, et un repli sur une autre passerelle est sans risque.
//
// ponytail: page PayDunya pour tous les moyens. API SoftPay (ouvre l'app Wave
// directement) si l'écran de plus fait perdre des ventes : elle exige l'e-mail
// du client et un code à saisir pour Orange.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/mikrotik/crypto";
import { countryForIntlPhone } from "@/lib/intl/countries";
import type { Balance, BalancesResult } from "./payout-providers";

export type OrgPaydunyaCreds = { masterKey: string; privateKey: string; token: string };

export function paydunyaBase(): string {
  return (process.env.PAYDUNYA_BASE_URL || "https://app.paydunya.com/api/v1").replace(/\/+$/, "");
}

function decrypted(enc: string | null | undefined): string | null {
  if (!enc) return null;
  try {
    return decryptSecret(enc).trim() || null;
  } catch {
    return null;
  }
}

/** Clés PayDunya ACTIVÉES d'une org (les trois sont exigées). */
export async function getOrgPaydunyaCreds(orgId: string): Promise<OrgPaydunyaCreds | null> {
  const [row] = await getDb()
    .select()
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, orgId),
        eq(paymentGateways.provider, "paydunya"),
        eq(paymentGateways.enabled, true),
      ),
    )
    .limit(1);
  const privateKey = decrypted(row?.apiKeyEncrypted);
  const masterKey = decrypted(row?.apiKeyV4Encrypted);
  const token = decrypted(row?.webhookSecretV4Encrypted);
  return privateKey && masterKey && token ? { privateKey, masterKey, token } : null;
}

// « channels » documentés, par pays du numéro du client puis moyen du portail.
const CHANNELS: Record<string, Record<string, string>> = {
  CI: { wave: "wave-ci", orange_money: "orange-money-ci", mtn_money: "mtn-ci", moov_money: "moov-ci", djamo: "djamo-ci" },
  SN: { wave: "wave-senegal", orange_money: "orange-money-senegal", djamo: "djamo-sn" },
  BF: { orange_money: "orange-money-burkina", moov_money: "moov-burkina-faso" },
  BJ: { mtn_money: "mtn-benin", moov_money: "moov-benin" },
  TG: { moov_money: "moov-togo" },
  ML: { orange_money: "orange-money-mali", moov_money: "moov-ml" },
  CM: { mtn_money: "mtn-cameroun" },
};

/** Moyen PayDunya d'un moyen du portail pour ce numéro, ou null. Pure (testée). */
export function paydunyaChannel(method: string, phone: string): string | null {
  if (method === "card") return "card";
  const iso2 = countryForIntlPhone(phone.replace(/\D/g, "").replace(/^00/, ""))?.iso2 ?? "CI";
  return CHANNELS[iso2]?.[method] ?? null;
}

type Reply = { httpStatus: number; json: Record<string, unknown> | null };

async function call(creds: OrgPaydunyaCreds, path: string, init: RequestInit, f: typeof fetch, base = paydunyaBase()): Promise<Reply> {
  try {
    const res = await f(`${base}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "PAYDUNYA-MASTER-KEY": creds.masterKey,
        "PAYDUNYA-PRIVATE-KEY": creds.privateKey,
        "PAYDUNYA-TOKEN": creds.token,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    return { httpStatus: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { httpStatus: 0, json: null };
  }
}

/** PayDunya répond 200 même pour un refus : seul `response_code` « 00 » vaut succès. */
function refusal(r: Reply): string | null {
  if (r.httpStatus === 0) return "PayDunya injoignable.";
  if (r.json?.response_code === "00") return null;
  const text = typeof r.json?.response_text === "string" ? r.json.response_text.trim().slice(0, 200) : "";
  return text || `PayDunya a refusé la demande (${r.httpStatus}).`;
}

export type PaydunyaChargeInput = {
  orderId: string;
  amountFcfa: number;
  /** Moyen du portail (wave / mtn_money / …). */
  method: string;
  /** Numéro international du client (« +225… »). */
  phone: string;
  description: string;
  /** Nom affiché sur la page de paiement. */
  storeName: string;
  returnUrl: string;
  callbackUrl: string;
};

export type PaydunyaChargeResult =
  | { ok: true; reference: string; checkoutUrl: string }
  | { ok: false; error: string };

export async function createPaydunyaCharge(
  creds: OrgPaydunyaCreds,
  input: PaydunyaChargeInput,
  f: typeof fetch = fetch,
): Promise<PaydunyaChargeResult> {
  const channel = paydunyaChannel(input.method, input.phone);
  if (!channel) return { ok: false, error: "Opérateur non pris en charge par PayDunya pour ce numéro." };
  // PayDunya ajoute « ?token=… » à l'adresse de retour : ce dernier paramètre,
  // sans usage, l'absorbe si elle en porte déjà.
  const returnUrl = `${input.returnUrl}${input.returnUrl.includes("?") ? "&" : "?"}via=paydunya`;
  const r = await call(
    creds,
    "/checkout-invoice/create",
    {
      method: "POST",
      body: JSON.stringify({
        invoice: { total_amount: input.amountFcfa, description: input.description, channels: [channel] },
        store: { name: input.storeName },
        custom_data: { order_id: input.orderId },
        actions: { return_url: returnUrl, cancel_url: returnUrl, callback_url: input.callbackUrl },
      }),
    },
    f,
  );
  const error = refusal(r);
  if (error) return { ok: false, error };
  const reference = typeof r.json?.token === "string" ? r.json.token.trim() : "";
  const checkoutUrl = String(r.json?.response_text ?? "").trim();
  if (!reference || !checkoutUrl.startsWith("https://")) return { ok: false, error: "Réponse PayDunya incomplète." };
  return { ok: true, reference, checkoutUrl };
}

export type PaydunyaStatus = "pending" | "completed" | "failed" | "unknown";

/** Statut d'une facture → statut du portail. Pure (testée). */
export function paydunyaStatus(raw: unknown): PaydunyaStatus {
  switch (String(raw ?? "").toLowerCase()) {
    case "completed":
      return "completed";
    case "cancelled":
    case "failed":
      return "failed";
    case "pending":
      return "pending";
    default:
      return "unknown";
  }
}

export type PaydunyaStatusResult =
  | { ok: true; status: PaydunyaStatus; amount: number; orderId: string; failureReason?: string }
  | { ok: false; error: string };

/** Statut d'une facture par son token (autorité serveur). */
export async function getPaydunyaStatus(
  creds: OrgPaydunyaCreds,
  reference: string,
  f: typeof fetch = fetch,
): Promise<PaydunyaStatusResult> {
  const r = await call(creds, `/checkout-invoice/confirm/${encodeURIComponent(reference)}`, { method: "GET" }, f);
  const error = refusal(r);
  if (error) return { ok: false, error };
  const status = paydunyaStatus(r.json?.status);
  const invoice = (r.json?.invoice ?? {}) as { total_amount?: unknown };
  const custom = (r.json?.custom_data ?? {}) as { order_id?: unknown };
  const common = { amount: Number(invoice.total_amount) || 0, orderId: String(custom.order_id ?? "") };
  // Une facture de test « payée » n'apporte aucun argent.
  if (r.json?.mode === "test") return { ok: true, status: "failed", ...common, failureReason: "Paiement de test PayDunya." };
  const reason = String(r.json?.fail_reason ?? "").trim().slice(0, 120);
  return { ok: true, status, ...common, ...(status === "failed" && reason ? { failureReason: reason } : {}) };
}

/**
 * Soldes par pays (GET /v2/disburse/check-balance) : { success, "Balance CI":
 * "202.00 XOF", … }. PayDunya prévient que ce chiffre est approximatif : seul
 * son tableau de bord fait foi. Pays à 0 masqués ; tout à 0 → 0 XOF.
 */
export async function getPaydunyaBalances(creds: OrgPaydunyaCreds, f: typeof fetch = fetch): Promise<BalancesResult> {
  const r = await call(creds, "/disburse/check-balance", { method: "GET" }, f, paydunyaBase().replace(/\/v1$/, "/v2"));
  if (r.httpStatus === 0) return { ok: false, error: "PayDunya injoignable." };
  if (r.json?.success !== true) {
    const text = typeof r.json?.message === "string" ? r.json.message.trim().slice(0, 200) : "";
    return { ok: false, error: text || `PayDunya a refusé la lecture du solde (${r.httpStatus}).` };
  }
  const country = new Intl.DisplayNames("fr", { type: "region" });
  const all: Balance[] = [];
  for (const [key, value] of Object.entries(r.json)) {
    const iso2 = /^Balance ([A-Z]{2})$/.exec(key)?.[1];
    const m = /^(-?\d+(?:\.\d+)?)\s*([A-Z]{3})$/.exec(String(value).trim());
    if (iso2 && m) all.push({ currency: m[2], amount: Number(m[1]), label: country.of(iso2) ?? iso2 });
  }
  if (!all.length) return { ok: false, error: "Solde PayDunya illisible." };
  const kept = all.filter((b) => b.amount !== 0);
  return { ok: true, balances: kept.length ? kept : [{ currency: "XOF", amount: 0 }] };
}
