// Passerelle de paiement du portail captif, choisie PAR ZONE (routeur).
// Une org avec plusieurs zones peut encaisser la zone A par GeniusPay et la
// zone B par SasPay. `routers.portal_gateway` = null → automatique (SasPay
// s'il est activé, sinon GeniusPay — comportement d'origine). Une passerelle
// choisie mais désactivée/non configurée retombe sur l'automatique : le client
// doit toujours pouvoir payer.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getOrgGeniusCreds } from "@/lib/payment-gateways/geniuspay-org";
import { getOrgGeniusV4Key } from "@/lib/payment-gateways/geniuspay-v4";
import { getOrgSaspayCreds } from "@/lib/payment-gateways/saspay";

export const PORTAL_GATEWAYS = ["genius_pay", "saspay"] as const;
export type PortalGateway = (typeof PORTAL_GATEWAYS)[number];

export function isPortalGateway(v: unknown): v is PortalGateway {
  return typeof v === "string" && (PORTAL_GATEWAYS as readonly string[]).includes(v);
}

/** Choix pur : préférence de la zone si disponible, sinon SasPay puis GeniusPay. */
export function pickPortalGateway(
  preferred: string | null | undefined,
  available: ReadonlySet<PortalGateway>,
): PortalGateway | null {
  if (isPortalGateway(preferred) && available.has(preferred)) return preferred;
  if (available.has("saspay")) return "saspay";
  if (available.has("genius_pay")) return "genius_pay";
  return null;
}

/**
 * En zone SasPay, Orange/MTN/Moov partent chez Genius Pay s'il est actif :
 * SasPay ne renvoie aucun lien d'app pour eux (push, ou code #144*82# pour
 * Orange), Genius Pay si. SasPay garde Wave.
 */
export function operatorGoesToGenius(
  gateway: PortalGateway | null,
  method: string,
  available: ReadonlySet<PortalGateway>,
): boolean {
  return (
    gateway === "saspay" &&
    ["orange_money", "mtn_money", "moov_money"].includes(method) &&
    available.has("genius_pay")
  );
}

/** Passerelles du portail activées ET configurées pour l'org. */
export async function availablePortalGateways(orgId: string): Promise<Set<PortalGateway>> {
  const [saspay, genius, geniusV4] = await Promise.all([
    getOrgSaspayCreds(orgId),
    getOrgGeniusCreds(orgId),
    getOrgGeniusV4Key(orgId),
  ]);
  const out = new Set<PortalGateway>();
  if (saspay) out.add("saspay");
  if (genius || geniusV4) out.add("genius_pay");
  return out;
}

/** Passerelle qui encaisse une commande du portail de ce routeur (null = aucune). */
export async function resolvePortalGateway(
  orgId: string,
  routerId: string | null | undefined,
): Promise<PortalGateway | null> {
  let preferred: string | null = null;
  if (routerId) {
    const [r] = await getDb()
      .select({ portalGateway: routers.portalGateway })
      .from(routers)
      .where(and(eq(routers.id, routerId), eq(routers.orgId, orgId)))
      .limit(1);
    preferred = r?.portalGateway ?? null;
  }
  return pickPortalGateway(preferred, await availablePortalGateways(orgId));
}
