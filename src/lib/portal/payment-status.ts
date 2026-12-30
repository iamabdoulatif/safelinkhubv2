// Statut de paiement d'une commande portail, selon sa passerelle. Un seul point
// d'aiguillage pour /status et la réconciliation : GeniusPay (défaut) ou CinetPay
// (MTN/Moov en API directe). Les deux renvoient le même vocabulaire de statut.

import { getOrgGeniusCreds, getOrgPaymentStatus } from "@/lib/payment-gateways/geniuspay-org";
import { getCinetpayStatus, getOrgCinetpayCreds } from "@/lib/payment-gateways/cinetpay";
import { getOrgSaspayCreds, getSaspayStatus } from "@/lib/payment-gateways/saspay";
import { getOrgSebpayCreds, getSebpayStatus } from "@/lib/payment-gateways/sebpay";
import { getFeexpayStatus, getOrgFeexpayCreds } from "@/lib/payment-gateways/feexpay";
import { getOrgPaydunyaCreds, getPaydunyaStatus } from "@/lib/payment-gateways/paydunya";
import { getOrgGeniusV4Key, getV4PaymentStatus } from "@/lib/payment-gateways/geniuspay-v4";

export type PortalPaymentStatus = "pending" | "completed" | "failed" | "unknown";

export type PortalPaymentCheck =
  | { ok: true; status: PortalPaymentStatus; failureReason?: string }
  | { ok: false; error: string; reason: "no_gateway" | "check_failed" };

/** Interroge la bonne passerelle pour le statut d'un paiement (référence = merchant_transaction_id côté CinetPay). */
export async function checkPortalPaymentStatus(
  orgId: string,
  provider: string | null | undefined,
  reference: string,
): Promise<PortalPaymentCheck> {
  if (provider === "cinetpay") {
    const creds = await getOrgCinetpayCreds(orgId);
    if (!creds) return { ok: false, error: "Passerelle CinetPay indisponible.", reason: "no_gateway" };
    const st = await getCinetpayStatus(creds, reference);
    if (!st.ok) return { ok: false, error: `Confirmation CinetPay indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status };
  }
  if (provider === "geniuspay_v4") {
    const key = await getOrgGeniusV4Key(orgId);
    if (!key) return { ok: false, error: "Clé GeniusPay v4 indisponible.", reason: "no_gateway" };
    const st = await getV4PaymentStatus(key, reference);
    if (!st.ok) return { ok: false, error: `Confirmation GeniusPay v4 indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status };
  }
  if (provider === "saspay") {
    const creds = await getOrgSaspayCreds(orgId);
    if (!creds) return { ok: false, error: "Passerelle SasPay indisponible.", reason: "no_gateway" };
    const st = await getSaspayStatus(creds, reference);
    if (!st.ok) return { ok: false, error: `Confirmation SasPay indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status, failureReason: st.failureReason };
  }
  if (provider === "sebpay") {
    const creds = await getOrgSebpayCreds(orgId);
    if (!creds) return { ok: false, error: "Passerelle SebPay indisponible.", reason: "no_gateway" };
    const st = await getSebpayStatus(creds, reference);
    if (!st.ok) return { ok: false, error: `Confirmation SebPay indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status };
  }
  if (provider === "feexpay") {
    const creds = await getOrgFeexpayCreds(orgId);
    if (!creds) return { ok: false, error: "Passerelle FeexPay indisponible.", reason: "no_gateway" };
    const st = await getFeexpayStatus(creds, reference);
    if (!st.ok) return { ok: false, error: `Confirmation FeexPay indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status, failureReason: st.failureReason };
  }
  if (provider === "paydunya") {
    const creds = await getOrgPaydunyaCreds(orgId);
    if (!creds) return { ok: false, error: "Passerelle PayDunya indisponible.", reason: "no_gateway" };
    const st = await getPaydunyaStatus(creds, reference);
    if (!st.ok) return { ok: false, error: `Confirmation PayDunya indisponible : ${st.error}`, reason: "check_failed" };
    return { ok: true, status: st.status, failureReason: st.failureReason };
  }
  const creds = await getOrgGeniusCreds(orgId);
  if (!creds) return { ok: false, error: "Passerelle GeniusPay indisponible.", reason: "no_gateway" };
  const gp = await getOrgPaymentStatus(creds, reference);
  if (!gp.ok) return { ok: false, error: `Confirmation GeniusPay indisponible : ${gp.error}`, reason: "check_failed" };
  return { ok: true, status: gp.status };
}
