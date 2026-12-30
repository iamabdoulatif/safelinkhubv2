// Source unique des « ventes » de l'admin : seules les commandes du PORTAIL
// CAPTIF réellement encaissées par une passerelle (Genius Pay, SasPay…).
//
// Les tickets créés en lot, importés depuis un MikroTik, vendus par un agent
// ou générés en roaming ne passent par aucune passerelle : les compter comme
// du chiffre d'affaires gonflait le brut avec des codes jamais payés en ligne.
//
// `paid` → paiement confirmé (webhook ou poll GeniusPay) ; `fulfilling` et
// `fulfilled` → suite du même paiement (création du user hotspot). `pending`,
// `payment_initiating` et `failed` = aucun encaissement.
import { and, desc, eq, gte, inArray, lte, max, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { packages, portalCustomers, portalOrders, routers, vouchers } from "@/lib/db/schema";

/** Nom lisible de la passerelle d'une commande (`provider` vide = GeniusPay, l'historique). */
export function gatewayLabel(provider: string | null | undefined): string {
  switch (provider) {
    case "saspay":
      return "SasPay";
    case "sebpay":
      return "SebPay";
    case "feexpay":
      return "FeexPay";
    case "paydunya":
      return "PayDunya";
    case "cinetpay":
      return "CinetPay";
    case "geniuspay_v4":
    case "genius_pay":
    case null:
    case undefined:
    case "":
      return "Genius Pay";
    default:
      return provider;
  }
}

export const PAID_ORDER_STATUSES = ["paid", "fulfilling", "fulfilled"] as const;

export type PaidSale = {
  id: string;
  /** Code du ticket livré ; retombe sur le numéro du client si l'honneur a échoué. */
  username: string;
  /** Numéro du client (acheteur du portail captif). */
  phone: string;
  /** Nom complet de la fiche client (prénom + nom), saisi à la 1re commande, ou null. */
  customerName: string | null;
  /** Email de la fiche client, ou null si jamais renseigné. */
  customerEmail: string | null;
  /** Référence de la transaction chez la passerelle, ou null. */
  paymentReference: string | null;
  /** Passerelle qui a encaissé (« SasPay », « Genius Pay »…). */
  gateway: string;
  packageName: string;
  priceCents: number;
  commissionCents: number;
  status: string;
  createdAt: Date;
  /* La zone Wi-Fi d'où vient la vente. `router_id` est renseignée sur chaque
     commande du portail depuis toujours ; elle n'était simplement jamais lue. */
  routerId: string | null;
  routerName: string | null;
};

/**
 * Ventes encaissées d'une org, les plus récentes d'abord. `range` optionnel.
 * `scope` (ici et plus bas) : clause de `scopeRoutersClause`, pour un membre
 * limité à des sites. Une vente sans routeur en sort.
 */
export async function getPaidSales(
  orgId: string,
  range?: { from: Date; to: Date },
  scope?: SQL,
): Promise<PaidSale[]> {
  const db = getDb();

  const filters: SQL[] = [
    eq(portalOrders.orgId, orgId),
    inArray(portalOrders.status, [...PAID_ORDER_STATUSES]),
  ];
  if (range) {
    filters.push(gte(portalOrders.createdAt, range.from));
    filters.push(lte(portalOrders.createdAt, range.to));
  }

  const rows = await db
    .select({
      id: portalOrders.id,
      phone: portalOrders.phone,
      paymentReference: portalOrders.paymentReference,
      provider: portalOrders.provider,
      profileName: portalOrders.profileName,
      status: portalOrders.status,
      createdAt: portalOrders.createdAt,
      orderPriceCents: portalOrders.priceCents,
      username: vouchers.username,
      packageName: packages.name,
      packagePriceCents: packages.priceCents,
      commissionCents: packages.commissionCents,
      routerId: portalOrders.routerId,
      routerName: routers.name,
      customerFirstName: portalCustomers.firstName,
      customerLastName: portalCustomers.lastName,
      customerEmail: portalCustomers.email,
    })
    .from(portalOrders)
    // Jointures externes : un forfait supprimé ou un ticket non encore honoré
    // ne doit pas faire disparaître un paiement déjà encaissé.
    .leftJoin(packages, eq(portalOrders.packageId, packages.id))
    .leftJoin(vouchers, eq(portalOrders.voucherId, vouchers.id))
    // Externe elle aussi : un routeur retiré du parc ne doit pas faire
    // disparaître les ventes qu'il a encaissées.
    .leftJoin(routers, eq(portalOrders.routerId, routers.id))
    // Fiche client reliée par (org, numéro) : renseignée à la 1re commande du
    // numéro, elle rattache nom + email à TOUTES ses ventes (passées et futures).
    .leftJoin(
      portalCustomers,
      and(
        eq(portalCustomers.orgId, portalOrders.orgId),
        eq(portalCustomers.phone, portalOrders.phone),
      ),
    )
    .where(and(...filters, scope))
    .orderBy(desc(portalOrders.createdAt));

  // Le prix figé sur la commande fait foi (le forfait a pu changer de tarif
  // depuis) ; on retombe sur le tarif courant pour les commandes antérieures
  // au snapshot de prix.
  return rows.map((r) => ({
    id: r.id,
    username: r.username ?? r.phone,
    phone: r.phone,
    customerName: [r.customerFirstName, r.customerLastName].filter(Boolean).join(" ") || null,
    customerEmail: r.customerEmail ?? null,
    paymentReference: r.paymentReference ?? null,
    gateway: gatewayLabel(r.provider),
    packageName: r.packageName ?? r.profileName ?? "Forfait",
    priceCents: r.orderPriceCents ?? r.packagePriceCents ?? 0,
    commissionCents: r.commissionCents ?? 0,
    status: r.status,
    createdAt: r.createdAt,
    routerId: r.routerId ?? null,
    routerName: r.routerName ?? null,
  }));
}

export type SalesZone = { id: string; name: string; status: string; lastSale: Date | null };

/** Toutes les zones de l'org et leur dernière vente en ligne (null = jamais). */
export async function getSalesZones(orgId: string, scope?: SQL): Promise<SalesZone[]> {
  return getDb()
    .select({ id: routers.id, name: routers.name, status: routers.status, lastSale: max(portalOrders.createdAt) })
    .from(routers)
    .leftJoin(
      portalOrders,
      and(eq(portalOrders.routerId, routers.id), inArray(portalOrders.status, [...PAID_ORDER_STATUSES])),
    )
    .where(and(eq(routers.orgId, orgId), scope))
    .groupBy(routers.id);
}

/** Clé d'URL d'une passerelle (« Genius Pay » → « genius-pay »), pour le filtre ?gw=. */
export function gatewaySlug(label: string): string {
  return label.toLowerCase().replace(/\s+/g, "-");
}

/**
 * Taux de clients qui ont payé : numéros DISTINCTS ayant payé / ayant ouvert
 * une commande. Par numéro et non par commande : le portail crée une copie de
 * commande par moyen préparé d'avance (Wave, Orange…), qui gonflerait le
 * dénominateur sans qu'aucun client de plus n'ait essayé.
 */
export async function getBuyerConversion(
  orgId: string,
  range: { from: Date; to: Date },
  scope?: SQL,
): Promise<{ attempted: number; paid: number }> {
  const db = getDb();
  const [row] = await db
    .select({
      attempted: sql<number>`count(distinct ${portalOrders.phone})`,
      paid: sql<number>`count(distinct ${portalOrders.phone}) filter (where ${inArray(portalOrders.status, [...PAID_ORDER_STATUSES])})`,
    })
    .from(portalOrders)
    .leftJoin(routers, eq(portalOrders.routerId, routers.id))
    .where(and(eq(portalOrders.orgId, orgId), gte(portalOrders.createdAt, range.from), lte(portalOrders.createdAt, range.to), scope));
  return { attempted: Number(row?.attempted ?? 0), paid: Number(row?.paid ?? 0) };
}
