// Notification (IPN) PayDunya pour le PORTAIL CAPTIF : son adresse part avec
// chaque facture (`?org=` = l'org), rien à coller chez PayDunya. On NE FAIT PAS
// confiance au corps : il dit seulement QUEL token relire chez PayDunya avec les
// clés de l'org, et c'est PayDunya qui donne la commande (`custom_data.order_id`,
// écrit par nous à la création). Un paiement dont la réponse de création s'est
// perdue est donc livré quand même.

import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { portalOrders } from "@/lib/db/schema";
import { getOrgPaydunyaCreds, getPaydunyaStatus } from "@/lib/payment-gateways/paydunya";
import { fulfillPortalOrder, sendPortalTicketSms } from "@/lib/portal/fulfill";
import { closePaymentLaneForOrder } from "@/lib/portal/payment-lane-open";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const orgId = new URL(request.url).searchParams.get("org")?.trim() ?? "";
  if (!UUID.test(orgId)) return Response.json({ error: "missing org" }, { status: 400 });

  // Formulaire (application/x-www-form-urlencoded), tout sous la clé « data ».
  const ref = new URLSearchParams(await request.text()).get("data[invoice][token]")?.trim() ?? "";
  if (!ref) return Response.json({ received: true, handled: false, reason: "no token" });

  const creds = await getOrgPaydunyaCreds(orgId);
  if (!creds) return Response.json({ received: true, handled: false, reason: "no gateway" });

  const st = await getPaydunyaStatus(creds, ref);
  // Panne passagère : 500, et le cron rattrape une commande dont on a le token.
  if (!st.ok) return Response.json({ error: "retry" }, { status: 500 });
  if (!UUID.test(st.orderId)) return Response.json({ received: true, handled: false, reason: "no order" });

  const db = getDb();
  const [order] = await db
    .select({
      id: portalOrders.id,
      status: portalOrders.status,
      paymentReference: portalOrders.paymentReference,
      priceCents: portalOrders.priceCents,
    })
    .from(portalOrders)
    .where(and(eq(portalOrders.id, st.orderId), eq(portalOrders.orgId, orgId)))
    .limit(1);
  if (!order) return Response.json({ received: true, handled: false });
  if (order.status === "payment_initiating") return Response.json({ error: "retry" }, { status: 500 });

  if (st.status === "completed") {
    if (st.amount < (order.priceCents ?? Infinity)) {
      return Response.json({ received: true, handled: false, reason: "mismatch" });
    }
    // « failed » compris : expirée chez nous mais payée chez PayDunya.
    await db
      .update(portalOrders)
      .set({ status: "paid", provider: "paydunya", paymentReference: ref, failureReason: null })
      .where(and(eq(portalOrders.id, order.id), inArray(portalOrders.status, ["pending", "failed"])));
    after(async () => {
      const fulfilled = await fulfillPortalOrder(order.id, { sendSms: false });
      if (fulfilled.ok) await sendPortalTicketSms(order.id);
    });
    return Response.json({ received: true, handled: true });
  }
  // Un essai abandonné (autre token) ne doit pas faire échouer l'essai en cours.
  if (st.status === "failed" && order.paymentReference === ref) {
    await db
      .update(portalOrders)
      .set({ status: "failed", failureReason: st.failureReason ?? "Paiement échoué ou annulé." })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "pending")));
    after(() => closePaymentLaneForOrder(order.id));
    return Response.json({ received: true, handled: true });
  }
  return Response.json({ received: true, handled: false });
}
