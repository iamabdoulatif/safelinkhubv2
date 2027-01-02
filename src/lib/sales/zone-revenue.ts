import "server-only";
import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { mikhmonDailySales, packages, portalOrders, routers, vouchers } from "@/lib/db/schema";
import { dailySales, profileSellingPrice } from "@/lib/mikrotik/mikhmon-sales";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import { noterConnexions } from "@/lib/portal/carnet-appareils";
import { PAID_ORDER_STATUSES } from "./paid-orders";

type RouterRow = typeof routers.$inferSelect;

/** Lit tout le journal d'un routeur et remplace ses totaux par jour. Lecture seule côté routeur. */
export async function readMikhmonSales(router: RouterRow, timeoutMs = 90_000): Promise<void> {
  const db = getDb();
  const client = await connectToRouter(router, 15_000, 1);
  let rows: Record<string, string>[];
  let profiles: Record<string, string>[];
  try {
    // Les scripts MikHmon des forfaits : jusqu'à 22 s sur une grosse zone (31/12/2026). À 15 s, tout le relevé échouait.
    profiles = await client.talk(["/ip/hotspot/user/profile/print", "=.proplist=name,on-login"], timeoutMs);
    rows = await client.talk(["/system/script/print", "=.proplist=name", "?comment=mikhmon"], timeoutMs);
  } finally {
    client.close();
  }
  // Quel téléphone a ouvert quel ticket : Noura s'en sert au portail (lib/portal/carnet-appareils).
  await noterConnexions(router.id, rows.map((r) => r.name)).catch((e) => console.warn("[carnet] %s : %s", router.name, e instanceof Error ? e.message : e));
  // Codes payés en ligne, de TOUTE l'organisation : un ticket s'achète dans une zone et sert dans une autre.
  const online = await db
    .select({ code: vouchers.username })
    .from(portalOrders)
    .innerJoin(vouchers, eq(vouchers.id, portalOrders.voucherId))
    .where(and(eq(portalOrders.orgId, router.orgId), inArray(portalOrders.status, [...PAID_ORDER_STATUSES])));
  const prices = new Map(profiles.flatMap((p) => {
    const price = profileSellingPrice(p["on-login"]);
    return p.name && price !== null ? [[p.name, price] as const] : [];
  }));
  const days = dailySales(rows.map((r) => r.name), new Set(online.map((o) => o.code)), prices);

  // Les jours absents du journal (purgé, routeur remis à neuf) gardent leur total.
  for (let i = 0; i < days.length; i += 500) {
    await db
      .insert(mikhmonDailySales)
      .values(days.slice(i, i + 500).map((d) => ({ routerId: router.id, ...d })))
      .onConflictDoUpdate({
        target: [mikhmonDailySales.routerId, mikhmonDailySales.day],
        set: {
          sales: sql`excluded.sales`, amount: sql`excluded.amount`,
          onlineSales: sql`excluded.online_sales`, onlineAmount: sql`excluded.online_amount`,
        },
      });
  }
  await db.update(routers).set({ mikhmonSalesReadAt: new Date() }).where(eq(routers.id, router.id));
}

const HOUR = 3_600_000;
/** Un routeur illisible n'est pas repris avant une heure. ponytail: en mémoire, un redémarrage retente. */
const attempts = new Map<string, number>();
let reading = false;

/**
 * Relève les deux zones en ligne les plus anciennement lues. Appelé toutes les
 * 2 min par le cron : le parc (47 routeurs) est relu environ chaque heure, sans
 * jamais charger deux fois le même routeur.
 */
export async function readStalestMikhmonSales(): Promise<void> {
  if (reading) return;
  reading = true;
  try {
    const before = new Date(Date.now() - HOUR);
    const stale = await getDb()
      .select()
      .from(routers)
      .where(and(eq(routers.status, "online"), or(isNull(routers.mikhmonSalesReadAt), lt(routers.mikhmonSalesReadAt, before))))
      .orderBy(sql`${routers.mikhmonSalesReadAt} asc nulls first`);
    for (const router of stale.filter((r) => (attempts.get(r.id) ?? 0) < before.getTime()).slice(0, 2)) {
      attempts.set(router.id, Date.now());
      await readMikhmonSales(router).catch((err) =>
        console.warn("[ventes mikhmon] %s : %s", router.name, err instanceof Error ? err.message : err),
      );
    }
  } finally {
    reading = false;
  }
}

export type ZoneRevenue = {
  zone: string;
  /** Francs encaissés par les passerelles du portail (SaaS). */
  online: number;
  onlineSales: number;
  /** Francs du journal MikHmon, sans les tickets déjà payés en ligne. */
  mikhmon: number;
  mikhmonSales: number;
  /** Dernier relevé du journal ; null = jamais lu. */
  readAt: string | null;
  /** Routeur sorti du compte : seules ses ventes en ligne restent. */
  removed?: true;
};

/**
 * Revenu de chaque zone sur une période : passerelles + MikHmon.
 * `orgId` : ajoute les ventes en ligne des zones retirées du compte.
 */
export async function getZoneRevenue(
  zones: readonly Pick<RouterRow, "id" | "name" | "mikhmonSalesReadAt">[],
  range: { from: Date; to: Date; fromParam: string; toParam: string },
  orgId?: string,
): Promise<ZoneRevenue[]> {
  const db = getDb();
  const ids = zones.map((z) => z.id);
  if (ids.length === 0 && !orgId) return [];
  const [orders, journal] = await Promise.all([
    db
      .select({
        routerId: portalOrders.routerId,
        sales: sql<number>`count(*)::int`,
        // « Cents » dans le nom, francs entiers en base ; prix figé sur la commande d'abord (comme /admin/sales).
        amount: sql<number>`coalesce(sum(coalesce(${portalOrders.priceCents}, ${packages.priceCents}, 0)), 0)::int`,
      })
      .from(portalOrders)
      .leftJoin(packages, eq(packages.id, portalOrders.packageId))
      .where(
        and(
          orgId ? eq(portalOrders.orgId, orgId) : inArray(portalOrders.routerId, ids),
          inArray(portalOrders.status, [...PAID_ORDER_STATUSES]),
          gte(portalOrders.createdAt, range.from),
          lte(portalOrders.createdAt, range.to),
        ),
      )
      .groupBy(portalOrders.routerId),
    ids.length === 0
      ? []
      : db
          .select({
            routerId: mikhmonDailySales.routerId,
            sales: sql<number>`sum(${mikhmonDailySales.sales} - ${mikhmonDailySales.onlineSales})::int`,
            amount: sql<number>`sum(${mikhmonDailySales.amount} - ${mikhmonDailySales.onlineAmount})::int`,
          })
          .from(mikhmonDailySales)
          .where(and(inArray(mikhmonDailySales.routerId, ids), gte(mikhmonDailySales.day, range.fromParam), lte(mikhmonDailySales.day, range.toParam)))
          .groupBy(mikhmonDailySales.routerId),
  ]);

  const line = (id: string | null, zone: string, readAt: Date | null): ZoneRevenue => {
    const online = orders.find((o) => o.routerId === id);
    const cash = journal.find((j) => j.routerId === id);
    return {
      zone, readAt: readAt?.toISOString() ?? null,
      online: online?.amount ?? 0, onlineSales: online?.sales ?? 0,
      mikhmon: cash?.amount ?? 0, mikhmonSales: cash?.sales ?? 0,
    };
  };
  const removed = orders.filter((o) => !o.routerId || !ids.includes(o.routerId));
  return [
    ...zones.map((z) => line(z.id, z.name, z.mikhmonSalesReadAt)),
    ...removed.map((o) => ({ ...line(o.routerId, "Zone retirée", null), removed: true as const })),
  ].sort((a, b) => b.online + b.mikhmon - (a.online + a.mikhmon));
}
