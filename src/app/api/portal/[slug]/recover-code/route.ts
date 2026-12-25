// Endpoint PUBLIC « J'ai déjà payé — retrouver mon code » (page /portal/recover
// et Noura). Le client saisit le numéro de l'achat, on retrouve son dernier
// ticket payé et on confirme/honore si besoin.
//
// CONNAÎTRE UN NUMÉRO N'EST PAS UNE PREUVE : n'importe qui prenait le ticket
// d'un autre en tapant son numéro. Le code n'est donc AFFICHÉ qu'au téléphone
// qui a acheté (même adresse MAC que la commande) ou à qui présente la commande
// elle-même (identifiant impossible à deviner). Pour tous les autres, il part
// par SMS ou WhatsApp au numéro de l'achat. Rate-limité par IP. Aucune session.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, portalOrders, routers } from "@/lib/db/schema";
import { normalizeMac, recoverLatestPortalCode, renvoyerCode } from "@/lib/portal/fulfill";
import { contactsDuRouteur } from "@/lib/portal/noura-portail";
import { buildRouterLoginUrl } from "@/lib/portal/router-login-url";
import { corsJson, corsPreflight } from "@/lib/portal/cors";
import { getOrgDial } from "@/lib/portal/org-dial";
import { maskPhone, sanitizeClientDial, toInternational } from "@/lib/portal/otp";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return corsJson({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const limit = await enforcePublicSubmissionRateLimit("recover");
  if (!limit.allowed) {
    return corsJson({ error: limit.error }, { status: 429 });
  }

  const db = getDb();
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!org) return corsJson({ error: "Organisation inconnue." }, { status: 404 });

  const { dialCode: orgDial } = await getOrgDial(org.id);
  const dialCode = sanitizeClientDial(body.dialCode, orgDial);
  const phone = toInternational(String(body.phone ?? ""), dialCode);
  if (phone.length < 8) return corsJson({ error: "Numéro invalide." }, { status: 400 });

  const recovered = await recoverLatestPortalCode(org.id, phone);
  if (!recovered.found) {
    return corsJson(
      { found: false, error: "Aucun achat en ligne trouvé pour ce numéro." },
      { status: 404 },
    );
  }
  if (!recovered.ready) {
    return corsJson({ found: true, ready: false, pendingPayment: recovered.pendingPayment });
  }

  const commun = { found: true, ready: true, packageName: recovered.packageName };
  // Un ticket terminé : le dire, plutôt que renvoyer un code qui sera refusé.
  if (recovered.expiresAt && recovered.expiresAt.getTime() < Date.now()) {
    return corsJson({ ...commun, expired: true });
  }

  const [order] = await db
    .select({ routerId: portalOrders.routerId, mac: portalOrders.mac })
    .from(portalOrders)
    .where(eq(portalOrders.id, recovered.orderId))
    .limit(1);
  const mac = normalizeMac(String(body.mac ?? ""));
  const preuve = body.orderId === recovered.orderId || (mac !== "" && mac === order?.mac);
  if (preuve) {
    return corsJson({
      ...commun,
      code: recovered.code,
      loginUrl: order?.routerId ? await buildRouterLoginUrl(order.routerId) : null,
    });
  }

  const renvoi = await renvoyerCode(recovered.orderId);
  if (renvoi.envoye) return corsJson({ ...commun, ...renvoi, phone: maskPhone(phone) });
  const [router] = order?.routerId
    ? await db
        .select({ portalSupportWhatsapp: routers.portalSupportWhatsapp, portalSupportPhone: routers.portalSupportPhone })
        .from(routers)
        .where(eq(routers.id, order.routerId))
        .limit(1)
    : [];
  return corsJson({ ...commun, ...renvoi, support: router && contactsDuRouteur(router) });
}
