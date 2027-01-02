// Passerelle de paiement du portail captif, choisie PAR ZONE (routeur).
// Une org avec plusieurs zones peut encaisser la zone A par GeniusPay et la
// zone B par SasPay. `routers.portal_gateway` = null → automatique (SasPay
// s'il est activé, sinon GeniusPay — comportement d'origine — sinon SebPay, sinon FeexPay, sinon PayDunya). Une passerelle
// choisie mais désactivée/non configurée retombe sur l'automatique : le client
// doit toujours pouvoir payer.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getOrgGeniusCreds } from "@/lib/payment-gateways/geniuspay-org";
import { getOrgGeniusV4Key } from "@/lib/payment-gateways/geniuspay-v4";
import { getOrgSaspayCreds } from "@/lib/payment-gateways/saspay";
import { getOrgSebpayCreds } from "@/lib/payment-gateways/sebpay";
import { getOrgFeexpayCreds } from "@/lib/payment-gateways/feexpay";
import { getOrgPaydunyaCreds } from "@/lib/payment-gateways/paydunya";

export const PORTAL_GATEWAYS = ["genius_pay", "saspay", "sebpay", "feexpay", "paydunya"] as const;
export type PortalGateway = (typeof PORTAL_GATEWAYS)[number];

export function isPortalGateway(v: unknown): v is PortalGateway {
  return typeof v === "string" && (PORTAL_GATEWAYS as readonly string[]).includes(v);
}

/** Choix pur : préférence de la zone si disponible, sinon SasPay, GeniusPay, SebPay, FeexPay puis PayDunya. */
export function pickPortalGateway(
  preferred: string | null | undefined,
  available: ReadonlySet<PortalGateway>,
): PortalGateway | null {
  if (isPortalGateway(preferred) && available.has(preferred)) return preferred;
  if (available.has("saspay")) return "saspay";
  if (available.has("genius_pay")) return "genius_pay";
  // En dernier : activer SebPay, FeexPay ou PayDunya ne change rien aux zones déjà en service.
  if (available.has("sebpay")) return "sebpay";
  if (available.has("feexpay")) return "feexpay";
  if (available.has("paydunya")) return "paydunya";
  return null;
}

/**
 * En zone SasPay, Orange (et Moov, voir plus bas) part chez Genius Pay (s'il est actif) : SasPay
 * exige pour lui un code #144*82# infaisable depuis la fenêtre Wi-Fi iPhone,
 * alors que Genius Pay a une route Orange DIRECTE qui ouvre l'app.
 * MTN/Moov partent aussi chez Genius Pay (SasPay les refuse, voir plus bas) ;
 * chez SasPay c'était un push direct sur le téléphone (PIN, sans internet). Chez Genius Pay ils n'ont AUCUNE route directe — MTN passe par
 * Paystack, Moov par PAL (rails CI relevés le 06/12/2026) : page web, pas
 * d'app. SasPay garde aussi Wave. Djamo n'existe que chez Genius Pay, et la
 * carte aussi : SasPay ne prend pas les cartes (« Opérateur non pris en
 * charge » au portail avant ce correctif).
 *
 * Fenêtre Wi-Fi ANDROID (`android`) : l'inverse pour Orange. Elle n'ouvre
 * aucune app (le lien Genius Pay y finit sur « nécessite l'ouverture d'une
 * autre application »), mais son lien tel: ouvre le composeur — le code
 * #144*82# de SasPay s'y fait sans quitter la fenêtre.
 */
export function operatorGoesToGenius(
  gateway: PortalGateway | null,
  method: string,
  available: ReadonlySet<PortalGateway>,
  android = false,
): boolean {
  // SebPay ne prend ni la carte ni Djamo ; ses quatre opérateurs restent chez lui.
  if (gateway === "sebpay") return (method === "djamo" || method === "card") && available.has("genius_pay");
  // FeexPay prend Djamo mais pas la carte (vérification FeexPay à part + e-mail du client).
  // PayDunya prend tout ; la carte va d'abord chez Genius Pay, dont les pages
  // 3-D Secure sont déjà ouvertes avant connexion.
  if (gateway === "feexpay" || gateway === "paydunya") return method === "card" && available.has("genius_pay");
  if (android && method === "orange_money") return false;
  return (
    gateway === "saspay" &&
    // MTN/Moov : SasPay les refuse systématiquement (« Refusé par l'opérateur. »,
    // Moov 5/5 et MTN 5/5 au 07/12/2026, avec de vrais numéros) → Genius Pay.
    (method === "orange_money" ||
      method === "mtn_money" ||
      method === "moov_money" ||
      method === "djamo" ||
      method === "card") &&
    available.has("genius_pay")
  );
}

/** Moyens proposés au portail captif, dans l'ordre d'affichage. */
export const PORTAL_METHODS = [
  { id: "wave", label: "Wave", logo: "/payment/wave.png" },
  { id: "orange_money", label: "Orange Money", logo: "/payment/orange.png" },
  { id: "mtn_money", label: "MTN MoMo", logo: "/payment/mtn-momo.png" },
  { id: "moov_money", label: "Moov Money", logo: "/payment/moov.png" },
  { id: "djamo", label: "Djamo", logo: "/payment/djamo.png" },
  { id: "card", label: "Visa / Mastercard", logo: "/payment/mastercard.svg" },
] as const;

/** Ce que vit le client au portail : l'app s'ouvre, PIN poussé sur le
 *  téléphone, code USSD à composer avant, page web, page carte, ou rien. */
export type PortalExperience = "app" | "push" | "code" | "web" | "card" | "none";

/**
 * Qui encaisse `method` dans une zone dont la passerelle effective est
 * `zoneGateway`, et ce que voit le client. Miroir de /api/portal/[slug]/pay :
 * à garder aligné si le routage y change.
 */
export function portalRoute(
  zoneGateway: PortalGateway | null,
  method: string,
  available: ReadonlySet<PortalGateway>,
  hasGeniusV4: boolean,
): { via: PortalGateway | null; experience: PortalExperience } {
  if (!zoneGateway) return { via: null, experience: "none" };
  const via = operatorGoesToGenius(zoneGateway, method, available) ? "genius_pay" : zoneGateway;
  if (via === "saspay") {
    const exp: Record<string, PortalExperience> = {
      wave: "app",
      orange_money: "code",
      mtn_money: "push",
      moov_money: "push",
    };
    return { via, experience: exp[method] ?? "none" };
  }
  if (via === "sebpay") {
    // Collecte directe. Sans l'autorisation « API directe » de SebPay, tous
    // passent par sa page web (repli de createSebpayCharge).
    const exp: Record<string, PortalExperience> = {
      wave: "app",
      orange_money: "web",
      mtn_money: "push",
      moov_money: "push",
    };
    return { via, experience: exp[method] ?? "none" };
  }
  if (via === "feexpay") {
    const exp: Record<string, PortalExperience> = {
      wave: "app",
      orange_money: "app", // page mpayment : ouvre Max it
      mtn_money: "push",
      moov_money: "push",
      djamo: "web",
    };
    return { via, experience: exp[method] ?? "none" };
  }
  // Page PayDunya limitée au moyen choisi (paydunya.ts).
  if (via === "paydunya") return { via, experience: method === "card" ? "card" : "web" };
  const exp: Record<string, PortalExperience> = {
    wave: "app",
    // PaiementPro (compte geniuspay.ci) : page Orange qui ouvre Max it ;
    // MTN/Moov = demande poussée au téléphone, le portail ouvre l'app.
    // MTN avec clé v4 : page Paystack.
    orange_money: "app",
    mtn_money: hasGeniusV4 ? "web" : "push",
    moov_money: "push",
    djamo: hasGeniusV4 ? "app" : "none",
    card: "card",
  };
  return { via, experience: exp[method] ?? "none" };
}

/** Passerelles du portail activées ET configurées pour l'org. */
export async function availablePortalGateways(orgId: string): Promise<Set<PortalGateway>> {
  const [saspay, genius, geniusV4, sebpay, feexpay, paydunya] = await Promise.all([
    getOrgSaspayCreds(orgId),
    getOrgGeniusCreds(orgId),
    getOrgGeniusV4Key(orgId),
    getOrgSebpayCreds(orgId),
    getOrgFeexpayCreds(orgId),
    getOrgPaydunyaCreds(orgId),
  ]);
  const out = new Set<PortalGateway>();
  if (saspay) out.add("saspay");
  if (genius || geniusV4) out.add("genius_pay");
  if (sebpay) out.add("sebpay");
  if (feexpay) out.add("feexpay");
  if (paydunya) out.add("paydunya");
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
