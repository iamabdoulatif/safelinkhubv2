import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { autoSetupAuthorizations, orgPayouts, remoteAccessAuthorizations, users } from "@/lib/db/schema";
import { getPaidSales } from "@/lib/sales/paid-orders";
import { getPayoutCommissionBps } from "@/lib/payment-gateways/payout-commission";

export type Gain = { label: string; count: number; month: number; total: number };

/** Mois en cours et cumul. Abidjan est à l'heure UTC, comme la base. */
const totals = (amount: PgColumn, at: PgColumn) => ({
  count: sql<number>`count(*)::int`,
  month: sql<number>`coalesce(sum(${amount}) filter (where ${at} >= date_trunc('month', now())), 0)::int`,
  total: sql<number>`coalesce(sum(${amount}), 0)::int`,
});

/** Ventes du portail payées en mobile money chez l'organisation, par passerelle. */
export async function getMobileMoneyGains(orgId: string, now = new Date()): Promise<Gain[]> {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const by = new Map<string, Gain>();
  for (const s of await getPaidSales(orgId)) {
    const g = by.get(s.gateway) ?? { label: s.gateway, count: 0, month: 0, total: 0 };
    g.count += 1;
    g.total += s.priceCents;
    if (s.createdAt >= first) g.month += s.priceCents;
    by.set(s.gateway, g);
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

/**
 * Ce que les organisations ont payé à la plateforme. Mêmes règles que l'Analyse
 * commerciale : demandes approuvées, sans les auto-setups du super-admin.
 * Appelant : page réservée au super-admin.
 */
export async function getServiceGains() {
  const db = getDb();
  const s = autoSetupAuthorizations;
  const r = remoteAccessAuthorizations;
  const paidSetup = and(eq(s.status, "approved"), sql`${users.role} is distinct from 'superadmin'`);
  const [[setup], [remote], [setupOnline], [remoteOnline], commissions, bps] = await Promise.all([
    db.select(totals(s.amountFcfa, s.createdAt)).from(s).leftJoin(users, eq(s.userId, users.id)).where(paidSetup),
    db.select(totals(r.amountFcfa, r.createdAt)).from(r).where(eq(r.status, "approved")),
    db.select(totals(s.amountFcfa, s.createdAt)).from(s).leftJoin(users, eq(s.userId, users.id)).where(and(paidSetup, isNotNull(s.paymentReference))),
    db.select(totals(r.amountFcfa, r.createdAt)).from(r).where(and(eq(r.status, "approved"), isNotNull(r.paymentReference))),
    db.select({ status: orgPayouts.status, ...totals(orgPayouts.amountFcfa, orgPayouts.createdAt) }).from(orgPayouts).where(eq(orgPayouts.purpose, "commission")).groupBy(orgPayouts.status),
    getPayoutCommissionBps(),
  ]);
  const got = commissions.find((c) => c.status === "succeeded") ?? { count: 0, month: 0, total: 0 };
  const rows: Gain[] = [
    { label: "Auto-setup", ...setup },
    { label: "Accès distants", ...remote },
    { label: "Commissions retraits", count: got.count, month: got.month, total: got.total },
  ];
  const online = setupOnline.total + remoteOnline.total;
  return {
    rows,
    online,
    manual: setup.total + remote.total - online,
    commissionBps: bps,
    commissionsLost: commissions.filter((c) => ["failed", "cancelled", "reversed"].includes(c.status)).reduce((n, c) => n + c.count, 0),
  };
}
