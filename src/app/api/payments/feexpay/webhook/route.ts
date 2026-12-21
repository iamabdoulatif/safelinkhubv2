// Webhook FeexPay pour le PORTAIL CAPTIF. L'URL (`?org=` = l'org) se colle dans
// app-v2.feexpay.me → Webhook. On NE FAIT PAS confiance au corps : il dit
// seulement QUELLE référence relire chez FeexPay avec la clé de l'org.
//
// Secret fxp_whsec_ enregistré → signature exigée. Elle seule permet de retrouver
// une commande par `callback_info` (réponse de création perdue) : sans elle,
// n'importe qui pourrait présenter le paiement d'un autre.

import { after } from "next/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { portalOrders } from "@/lib/db/schema";
import {
  getFeexpayStatus,
  getOrgFeexpayCreds,
  getOrgFeexpayWebhookSecret,
  verifyFeexpaySignature,
} from "@/lib/payment-gateways/feexpay";
import { fulfillPortalOrder, sendPortalTicketSms } from "@/lib/portal/fulfill";
import { closePaymentLaneForOrder } from "@/lib/portal/payment-lane-open";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const orgId = new URL(request.url).searchParams.get("org")?.trim() ?? "";
  if (!UUID.test(orgId)) return Response.json({ error: "missing org" }, { status: 400 });

  const rawBody = await request.text();
  const { configured, secret } = await getOrgFeexpayWebhookSecret(orgId);
  const signed = secret !== null && verifyFeexpaySignature({ rawBody, headers: request.headers, secret });
  if (configured && !signed) return Response.json({ error: "invalid signature" }, { status: 401 });

  let body: { reference?: unknown; callback_info?: unknown } | null = null;
  try {
    body = JSON.parse(rawBody);
  } catch {
    /* corps illisible : pas de référence */
  }
  const ref = String(body?.reference ?? "").trim();
  if (!ref) return Response.json({ received: true, handled: false, reason: "no reference" });
  const info = String(body?.callback_info ?? "").trim();

  const db = getDb();
  const byReference = and(eq(portalOrders.provider, "feexpay"), eq(portalOrders.paymentReference, ref));
  const [order] = await db
    .select({
      id: portalOrders.id,
      status: portalOrders.status,
      paymentReference: portalOrders.paymentReference,
      priceCents: portalOrders.priceCents,
    })
    .from(portalOrders)
    .where(
      and(
        eq(portalOrders.orgId, orgId),
        signed && UUID.test(info) ? or(byReference, eq(portalOrders.id, info)) : byReference,
      ),
    )
    .limit(1);
  // Inconnue ici (ex. un retrait, relu par le cron) : 200, rien à renvoyer.
  if (!order) return Response.json({ received: true, handled: false });

  const creds = await getOrgFeexpayCreds(orgId);
  if (!creds) return Response.json({ received: true, handled: false, reason: "no gateway" });

  const st = await getFeexpayStatus(creds, ref);
  // Erreur passagère, ou commande encore en création : 500 → FeexPay renvoie,
  // et le cron rattrape.
  if (!st.ok || order.status === "payment_initiating") {
    return Response.json({ error: "retry" }, { status: 500 });
  }

  const orderId = order.id;
  const known = order.paymentReference === ref;
  // Référence jamais enregistrée : FeexPay lui-même doit la rattacher à cette
  // commande, pour au moins son prix.
  if (!known && (st.callbackInfo !== orderId || st.amount < (order.priceCents ?? Infinity))) {
    return Response.json({ received: true, handled: false, reason: "mismatch" });
  }

  if (st.status === "completed") {
    // « failed » compris : expirée chez nous mais payée chez FeexPay.
    await db
      .update(portalOrders)
      .set({ status: "paid", provider: "feexpay", paymentReference: ref, failureReason: null })
      .where(and(eq(portalOrders.id, orderId), inArray(portalOrders.status, ["pending", "failed"])));
    after(async () => {
      const fulfilled = await fulfillPortalOrder(orderId, { sendSms: false });
      if (fulfilled.ok) await sendPortalTicketSms(orderId);
    });
    return Response.json({ received: true, handled: true });
  }
  // Un essai abandonné (autre référence) ne doit pas faire échouer l'essai en cours.
  if (st.status === "failed" && known) {
    await db
      .update(portalOrders)
      .set({ status: "failed", failureReason: st.failureReason ?? "Paiement échoué ou annulé." })
      .where(and(eq(portalOrders.id, orderId), eq(portalOrders.status, "pending")));
    after(() => closePaymentLaneForOrder(orderId));
    return Response.json({ received: true, handled: true });
  }
  return Response.json({ received: true, handled: false });
}
