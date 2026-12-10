// Webhook SebPay pour le PORTAIL CAPTIF. Comme SasPay, on NE FAIT PAS confiance
// au corps : il ne sert qu'à savoir QUELLE référence relire chez SebPay avec
// les clés de l'org. Pas besoin du secret de signature. `?org=` = l'org.
//
// La commande se retrouve par NOTRE référence (elle contient son id) et non par
// la référence enregistrée : un paiement dont la réponse de création s'est
// perdue est livré quand même, et le client n'est jamais débité sans ticket.

import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { portalOrders } from "@/lib/db/schema";
import { getOrgSebpayCreds, getSebpayStatus, parseSebpayReference } from "@/lib/payment-gateways/sebpay";
import { fulfillPortalOrder, sendPortalTicketSms } from "@/lib/portal/fulfill";
import { closePaymentLaneForOrder } from "@/lib/portal/payment-lane-open";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(request: Request) {
  const orgId = new URL(request.url).searchParams.get("org")?.trim() ?? "";
  if (!UUID.test(orgId)) return Response.json({ error: "missing org" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { external_reference?: unknown } | null;
  const ref = String(body?.external_reference ?? "").trim();
  const orderId = parseSebpayReference(ref)?.orderId;
  if (!orderId) return Response.json({ received: true, handled: false, reason: "no reference" });

  const db = getDb();
  const [order] = await db
    .select({ id: portalOrders.id, status: portalOrders.status, paymentReference: portalOrders.paymentReference })
    .from(portalOrders)
    .where(and(eq(portalOrders.id, orderId), eq(portalOrders.orgId, orgId)))
    .limit(1);
  if (!order) return Response.json({ received: true, handled: false });

  const creds = await getOrgSebpayCreds(orgId);
  if (!creds) return Response.json({ received: true, handled: false, reason: "no gateway" });

  const st = await getSebpayStatus(creds, ref);
  // Erreur passagère, ou commande encore en création : 500 → SebPay renvoie
  // (30 s puis 2 min) et le cron rattrape.
  if (!st.ok || order.status === "payment_initiating") {
    return Response.json({ error: "retry" }, { status: 500 });
  }

  if (st.status === "completed") {
    // « failed » compris : page expirée chez nous mais payée chez SebPay.
    await db
      .update(portalOrders)
      .set({ status: "paid", provider: "sebpay", paymentReference: ref, failureReason: null })
      .where(and(eq(portalOrders.id, orderId), inArray(portalOrders.status, ["pending", "failed"])));
    after(async () => {
      const fulfilled = await fulfillPortalOrder(orderId, { sendSms: false });
      if (fulfilled.ok) await sendPortalTicketSms(orderId);
    });
    return Response.json({ received: true, handled: true });
  }
  // Un essai abandonné (autre référence) ne doit pas faire échouer l'essai en cours.
  if (st.status === "failed" && order.paymentReference === ref) {
    await db
      .update(portalOrders)
      .set({ status: "failed", failureReason: "Paiement échoué ou annulé." })
      .where(and(eq(portalOrders.id, orderId), eq(portalOrders.status, "pending")));
    after(() => closePaymentLaneForOrder(orderId));
    return Response.json({ received: true, handled: true });
  }
  return Response.json({ received: true, handled: false });
}
