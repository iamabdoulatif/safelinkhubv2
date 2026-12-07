// Transmet le code OTP d'un paiement GeniusPay v4 au statut awaiting_otp
// (Orange Money : code généré par *144*82# sur le téléphone du client). Public
// (client final, sans session) : la commande doit appartenir à l'org du slug,
// être en v4 et encore en attente. La confirmation reste celle du sondage
// /status — l'OTP ne fait que relancer le paiement chez l'opérateur.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, portalOrders } from "@/lib/db/schema";
import { corsJson, corsPreflight } from "@/lib/portal/cors";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { getOrgGeniusV4Key, submitV4Otp } from "@/lib/payment-gateways/geniuspay-v4";

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const orderId = String(body.orderId ?? "").trim();
  const otp = String(body.otp ?? "").replace(/\s+/g, "");
  if (!orderId) return corsJson({ error: "Commande manquante." }, { status: 400 });
  if (!/^\d{4,8}$/.test(otp)) return corsJson({ error: "Code invalide (4 à 8 chiffres)." }, { status: 400 });

  const limit = await enforcePublicSubmissionRateLimit("portal_payment");
  if (!limit.allowed) return corsJson({ error: limit.error }, { status: 429 });

  const db = getDb();
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!org) return corsJson({ error: "Organisation inconnue." }, { status: 404 });

  const [order] = await db
    .select({ reference: portalOrders.paymentReference })
    .from(portalOrders)
    .where(
      and(
        eq(portalOrders.id, orderId),
        eq(portalOrders.orgId, org.id),
        eq(portalOrders.provider, "geniuspay_v4"),
        eq(portalOrders.status, "pending"),
      ),
    )
    .limit(1);
  if (!order?.reference) return corsJson({ error: "Commande introuvable ou déjà traitée." }, { status: 404 });

  const key = await getOrgGeniusV4Key(org.id);
  if (!key) return corsJson({ error: "Paiement en ligne non configuré." }, { status: 400 });

  const r = await submitV4Otp(key, order.reference, otp);
  if (!r.ok) return corsJson({ error: r.error }, { status: 422 });
  return corsJson({ ok: true });
}
