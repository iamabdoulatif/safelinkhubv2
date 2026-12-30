// Historique des retraits (org_payouts) : côté organisation (capacité
// « billing », sa seule organisation) et côté superadmin (tout le parc, filtre
// par organisation). Lecture seule, paginé.

import { and, count, desc, eq, inArray, ne, sql, sum, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, orgPayouts } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";

export const PAYOUT_HISTORY_PAGE_SIZE = 50;

/** Libellé + couleur de chaque statut, partagés par toutes les listes de retraits. */
export const PAYOUT_STATUS: Record<string, { label: string; cls: string }> = {
  awaiting_approval: { label: "En vérification", cls: "text-warn" },
  scheduled: { label: "Programmé", cls: "text-ink" },
  rejected: { label: "Refusé", cls: "text-err" },
  submitting: { label: "Envoi…", cls: "text-ink-soft" },
  pending: { label: "En cours", cls: "text-ink-soft" },
  processing: { label: "En cours", cls: "text-ink-soft" },
  succeeded: { label: "Versé", cls: "text-ok" },
  failed: { label: "Échoué", cls: "text-err" },
  cancelled: { label: "Annulé", cls: "text-err" },
  reversed: { label: "Annulé (reversé)", cls: "text-err" },
  unknown: { label: "À vérifier chez le fournisseur", cls: "text-warn" },
};

/** Filtres de statut proposés (regroupés : le détail reste dans la colonne). */
export const PAYOUT_STATUS_GROUPS = {
  succeeded: { label: "Versés", statuses: ["succeeded"] },
  open: {
    label: "En cours",
    statuses: ["awaiting_approval", "scheduled", "submitting", "pending", "processing", "unknown"],
  },
  void: { label: "Échoués / annulés", statuses: ["failed", "rejected", "cancelled", "reversed"] },
} as const;
export type PayoutStatusGroup = keyof typeof PAYOUT_STATUS_GROUPS;

export function isPayoutStatusGroup(v: unknown): v is PayoutStatusGroup {
  return typeof v === "string" && v in PAYOUT_STATUS_GROUPS;
}

export type PayoutHistoryFilters = { group?: string; orgId?: string; page?: string | number };

export type PayoutHistoryRow = {
  id: string;
  orgId: string;
  orgName: string;
  amountFcfa: number;
  feeFcfa: number | null;
  commissionFcfa: number;
  currency: string;
  provider: string;
  countryCode: string;
  phone: string;
  operator: string;
  purpose: string;
  status: string;
  riskScore: number | null;
  releaseAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
};

export type PayoutHistory = {
  rows: PayoutHistoryRow[];
  /** Lignes correspondant aux filtres (toutes pages). */
  total: number;
  /** Montant versé (succeeded) sur le périmètre filtré, devise XOF/XAF confondues. */
  paidAmount: number;
  page: number;
  pages: number;
  group: PayoutStatusGroup | null;
  orgId: string | null;
};

/** Numéro de page ≥ 1 depuis un paramètre d'URL. Pure. */
export function parsePage(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

async function queryHistory(scopeOrgId: string | null, f: PayoutHistoryFilters, withCommissions = false): Promise<PayoutHistory> {
  const db = getDb();
  const group = isPayoutStatusGroup(f.group) ? f.group : null;
  const where: SQL[] = [];
  if (scopeOrgId) where.push(eq(orgPayouts.orgId, scopeOrgId));
  // Côté organisation, la commission se lit sur le retrait qu'elle accompagne.
  if (!withCommissions) where.push(ne(orgPayouts.purpose, "commission"));
  if (group) where.push(inArray(orgPayouts.status, [...PAYOUT_STATUS_GROUPS[group].statuses]));
  const cond = where.length ? and(...where) : undefined;

  const [agg] = await db
    .select({
      n: count(),
      paid: sum(sql`case when ${orgPayouts.status} = 'succeeded' and ${orgPayouts.purpose} <> 'commission' then ${orgPayouts.amountFcfa} else 0 end`),
    })
    .from(orgPayouts)
    .where(cond);
  const total = Number(agg?.n ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAYOUT_HISTORY_PAGE_SIZE));
  const page = Math.min(parsePage(f.page), pages);

  const rows = await db
    .select({
      id: orgPayouts.id,
      orgId: orgPayouts.orgId,
      orgName: organizations.name,
      amountFcfa: orgPayouts.amountFcfa,
      feeFcfa: orgPayouts.feeFcfa,
      commissionFcfa: orgPayouts.commissionFcfa,
      currency: orgPayouts.currency,
      provider: orgPayouts.provider,
      countryCode: orgPayouts.countryCode,
      phone: orgPayouts.phone,
      operator: orgPayouts.operator,
      purpose: orgPayouts.purpose,
      status: orgPayouts.status,
      riskScore: orgPayouts.riskScore,
      releaseAt: orgPayouts.releaseAt,
      failureReason: orgPayouts.failureReason,
      createdAt: orgPayouts.createdAt,
    })
    .from(orgPayouts)
    .innerJoin(organizations, eq(organizations.id, orgPayouts.orgId))
    .where(cond)
    .orderBy(desc(orgPayouts.createdAt))
    .limit(PAYOUT_HISTORY_PAGE_SIZE)
    .offset((page - 1) * PAYOUT_HISTORY_PAGE_SIZE);

  return { rows, total, paidAmount: Number(agg?.paid ?? 0), page, pages, group, orgId: scopeOrgId };
}

/** Historique de SON organisation ; null = pas la capacité « billing ». */
export async function getOrgPayoutHistory(f: PayoutHistoryFilters): Promise<PayoutHistory | null> {
  const session = await requireCapability("billing");
  if (!session) return null;
  return queryHistory(session.orgId, { group: f.group, page: f.page });
}

/** Historique de tout le parc (filtre organisation facultatif) ; null = pas superadmin. */
export async function getAllPayoutHistory(
  f: PayoutHistoryFilters,
): Promise<(PayoutHistory & { orgs: { id: string; name: string }[] }) | null> {
  const session = await getSession();
  if (!session || !isSuperAdmin(session.role)) return null;
  const db = getDb();
  // Seules les organisations qui ont déjà demandé un retrait alimentent le filtre.
  const orgs = await db
    .selectDistinct({ id: organizations.id, name: organizations.name })
    .from(orgPayouts)
    .innerJoin(organizations, eq(organizations.id, orgPayouts.orgId))
    .orderBy(organizations.name);
  const orgId = orgs.some((o) => o.id === f.orgId) ? (f.orgId as string) : null;
  return { ...(await queryHistory(orgId, f, true)), orgs };
}
