// Webhook GeniusPay v4 (paiements portail Orange / MTN / Moov passés en v4).
// URL à saisir par l'org dans dash.geniuspay.ci → application → Intégration →
// Webhooks : https://<domaine>/api/payments/geniuspay/v4/webhook?org=<orgId>
// (affichée dans Réglages → Passerelles de paiement).
//
// Comme le webhook v1 « ?org= » : la SIGNATURE (secret whsec_ propre à l'org)
// est vérifiée AVANT toute lecture de commande — sans elle, rien ne se lit ni
// ne s'écrit, et la réponse ne dit rien de l'existence d'une commande. Signé,
// l'événement fait autorité : transaction.completed honore la commande tout de
// suite (le sondage /status et la réconciliation restent le filet).
// Doc : docs.geniuspay.ci → Webhooks (en-têtes X-GeniusPay-*, corps
// event_type / transaction_ref / new_status).

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { portalOrders } from "@/lib/db/schema";
import { getOrgGeniusV4WebhookSecret, verifyV4WebhookSignature } from "@/lib/payment-gateways/geniuspay-v4";
import { confirmSignedPortalPaymentByReference, fulfillPortalOrder, sendPortalTicketSms } from "@/lib/portal/fulfill";
import { closePaymentLaneForOrder } from "@/lib/portal/payment-lane-open";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  // Corps BRUT : la signature porte sur les octets reçus, pas sur un JSON re-sérialisé.
  const rawBody = await request.text();
  const orgId = new URL(request.url).searchParams.get("org")?.trim() ?? "";

  // Org inconnue, sans secret, ou signature fausse : même 401, rien n'est lu d'autre.
  const secret = UUID.test(orgId) ? await getOrgGeniusV4WebhookSecret(orgId) : null;
  const signed =
    secret !== null &&
    verifyV4WebhookSignature({
      rawBody,
      signatureHeader: request.headers.get("x-geniuspay-signature"),
      timestampHeader: request.headers.get("x-geniuspay-timestamp"),
      secret,
    });
  if (!signed) {
    console.warn("[geniuspay:v4:webhook] signature invalide", { orgId, hasSecret: secret !== null });
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  const eventType = request.headers.get("x-geniuspay-event") ?? String(body.event_type ?? "");
  const newStatus = String(body.new_status ?? "").toLowerCase();
  const orderId = String(body.transaction_ref ?? "");

  const succeeded = eventType === "transaction.completed" || newStatus === "completed";
  const failed =
    ["transaction.failed", "transaction.cancelled"].includes(eventType) ||
    newStatus === "failed" ||
    newStatus === "cancelled";
  // pending / processing : informatifs. Référence étrangère au portail (ex.
  // payout) : signée mais pas pour nous → 200 pour ne pas déclencher de renvois.
  if ((!succeeded && !failed) || !UUID.test(orderId)) {
    return Response.json({ received: true, handled: false });
  }

  const [order] = await getDb()
    .select({ paymentReference: portalOrders.paymentReference })
    .from(portalOrders)
    .where(
      and(eq(portalOrders.id, orderId), eq(portalOrders.orgId, orgId), eq(portalOrders.provider, "geniuspay_v4")),
    )
    .limit(1);
  if (!order) return Response.json({ received: true, handled: false });
  // Événement arrivé avant l'enregistrement de la référence (course rarissime
  // avec /pay) : 503 → GeniusPay renvoie dans ~20 s.
  if (!order.paymentReference) return Response.json({ error: "not ready" }, { status: 503 });

  try {
    const portal = await confirmSignedPortalPaymentByReference({
      orgId,
      reference: order.paymentReference,
      succeeded,
    });
    if (!portal.found || !portal.orderId) return Response.json({ received: true, handled: false });
    const id = portal.orderId;
    if (succeeded) {
      // Répondre vite (doc : 2xx immédiat), honorer ensuite.
      after(async () => {
        const fulfilled = await fulfillPortalOrder(id, { sendSms: false });
        if (fulfilled.ok) {
          await sendPortalTicketSms(id);
          revalidatePath("/admin/vouchers");
        }
      });
    } else {
      after(() => closePaymentLaneForOrder(id));
    }
    console.info("[geniuspay:v4:webhook] commande portail", { orderId: id, orgId, succeeded });
    return Response.json({ received: true, handled: true });
  } catch (e) {
    console.error("[geniuspay:v4:webhook] échec traitement", { orderId, orgId, error: String(e) });
    return Response.json({ error: "processing failed" }, { status: 500 });
  }
}
