// L'état du réseau « maintenant » pour le tableau de bord : lectures seules, en
// base (aucun routeur n'est interrogé pour afficher cette page).
import { and, count, desc, eq, gte, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerBackups, routerRestoreJobs, routers, sites, vpnAccessAuditEvents } from "@/lib/db/schema";
import { jobKind, type JobKind } from "./journal";
import { dernierContact } from "@/lib/mikrotik/dernier-contact";

export type FleetCell = {
  id: string;
  name: string;
  status: string;
  clients: number;
  /** Dernière réponse connue ; null = jamais vu. */
  seenAt: number | null;
};
/** Une heure de trafic cumulé ; null = aucun relevé cette heure-là (≠ zéro). */
export type TrafficHour = { at: number; down: number | null; up: number | null };
export type ActivityKind = "offline" | "backup" | JobKind | "access" | "linked";
export type Activity = { id: string; kind: ActivityKind; name: string; at: number; href: string };
export type NetworkNow = {
  fleet: FleetCell[];
  siteCount: number;
  traffic: TrafficHour[];
  activity: Activity[];
  /** Routeurs installés sans aucune sauvegarde des 7 derniers jours, éteints compris. */
  unsaved: number;
};

const HOUR = 3_600_000;

/** Pannes d'abord, installations ensuite, puis les zones les plus fréquentées. */
export function orderFleet(cells: FleetCell[]): FleetCell[] {
  const rank = (c: FleetCell) => (c.status === "online" ? 2 : c.status === "pending" || c.status === "installing" ? 1 : 0);
  return [...cells].sort((a, b) => rank(a) - rank(b) || b.clients - a.clients || a.name.localeCompare(b.name, "fr"));
}

/** Un routeur éteint compte aussi : sa copie vieillit comme les autres. */
export function countUnsaved(rows: { id: string; status: string }[], savedIds: Set<string | null>): number {
  return rows.filter((r) => r.status !== "pending" && r.status !== "installing" && !savedIds.has(r.id)).length;
}

/** 24 cases horaires, trous compris : une heure sans relevé reste vide. */
export function fillHours(rows: { at: number; down: number | null; up: number | null }[], now: number): TrafficHour[] {
  const byHour = new Map(rows.map((r) => [Math.floor(r.at / HOUR) * HOUR, r]));
  const last = Math.floor(now / HOUR) * HOUR;
  return Array.from({ length: 24 }, (_, i) => {
    const at = last - (23 - i) * HOUR;
    const row = byHour.get(at);
    return { at, down: row?.down ?? null, up: row?.up ?? null };
  });
}

export async function getNetworkNow(orgId: string, now: Date, scope?: SQL): Promise<NetworkNow> {
  const db = getDb();
  const rows = await db
    .select({
      id: routers.id,
      name: routers.name,
      status: routers.status,
      activeUsers: routers.activeUsers,
      lastSyncAt: routers.lastSyncAt,
      offlineAlertedAt: routers.offlineAlertedAt,
      createdAt: routers.createdAt,
      siteId: routers.siteId,
    })
    .from(routers)
    .where(and(eq(routers.orgId, orgId), scope));
  const ids = rows.map((r) => r.id);

  const fleet = orderFleet(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      // Un routeur tombé garde en base son dernier compte : ces clients n'y sont plus.
      clients: r.status === "online" ? (r.activeUsers ?? 0) : 0,
      seenAt: dernierContact(r)?.getTime() ?? null,
    })),
  );

  const [siteRows, trafficRows, backups, restores, accesses, saved] = await Promise.all([
    scope
      ? [{ n: new Set(rows.map((r) => r.siteId).filter(Boolean)).size }]
      : db.select({ n: count() }).from(sites).where(and(eq(sites.orgId, orgId), eq(sites.active, true))),
    ids.length ? hourlyTraffic(ids, now) : [],
    ids.length
      ? db
          .select({ id: routerBackups.id, routerId: routerBackups.routerId, name: routerBackups.routerName, at: routerBackups.createdAt })
          .from(routerBackups)
          .where(and(eq(routerBackups.orgId, orgId), inArray(routerBackups.routerId, ids)))
          .orderBy(desc(routerBackups.createdAt))
          .limit(6)
      : [],
    ids.length
      ? db
          .select({ id: routerRestoreJobs.id, routerId: routerRestoreJobs.targetRouterId, status: routerRestoreJobs.status, progress: routerRestoreJobs.progress, at: routerRestoreJobs.finishedAt })
          .from(routerRestoreJobs)
          .where(and(eq(routerRestoreJobs.orgId, orgId), inArray(routerRestoreJobs.targetRouterId, ids), isNotNull(routerRestoreJobs.finishedAt)))
          .orderBy(desc(routerRestoreJobs.finishedAt))
          .limit(6)
      : [],
    ids.length
      ? db
          .select({ id: vpnAccessAuditEvents.id, routerId: vpnAccessAuditEvents.routerId, at: vpnAccessAuditEvents.createdAt })
          .from(vpnAccessAuditEvents)
          .where(inArray(vpnAccessAuditEvents.routerId, ids))
          .orderBy(desc(vpnAccessAuditEvents.createdAt))
          .limit(6)
      : [],
    ids.length
      ? db
          .selectDistinct({ id: routerBackups.routerId })
          .from(routerBackups)
          .where(and(inArray(routerBackups.routerId, ids), gte(routerBackups.createdAt, new Date(now.getTime() - 7 * 24 * HOUR))))
      : [],
  ]);

  const nameOf = new Map(rows.map((r) => [r.id, r.name]));
  const sheet = (id: string | null, tab: string) => `/admin/router/${id}?tab=${tab}`;
  const activity: Activity[] = [
    ...rows
      .filter((r) => r.status === "offline" && r.offlineAlertedAt)
      .map((r) => ({ id: `o-${r.id}`, kind: "offline" as const, name: r.name, at: r.offlineAlertedAt!.getTime(), href: sheet(r.id, "diagnostic") })),
    // Deux au plus : lier dix routeurs d'un coup ne doit pas cacher une panne.
    ...[...rows].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 2).map((r) => ({ id: `l-${r.id}`, kind: "linked" as const, name: r.name, at: r.createdAt.getTime(), href: `/admin/router/${r.id}` })),
    ...backups.map((b) => ({ id: `b-${b.id}`, kind: "backup" as const, name: b.name, at: b.at.getTime(), href: "/admin/router/backups" })),
    ...restores.flatMap((r) => {
      const kind = jobKind(r);
      return kind ? [{ id: `r-${r.id}`, kind, name: nameOf.get(r.routerId!) ?? "", at: r.at!.getTime(), href: `/admin/router/${r.routerId}` }] : [];
    }),
    ...accesses.map((a) => ({ id: `a-${a.id}`, kind: "access" as const, name: nameOf.get(a.routerId) ?? "", at: a.at.getTime(), href: "/admin/remote-access" })),
  ];

  const savedIds = new Set(saved.map((s) => s.id));
  return {
    fleet,
    siteCount: siteRows[0]?.n ?? 0,
    traffic: fillHours(trafficRows, now.getTime()),
    activity: activity.sort((a, b) => b.at - a.at).slice(0, 7),
    unsaved: countUnsaved(rows, savedIds),
  };
}

/** Débit horaire : moyenne de l'heure par routeur, puis somme des routeurs mesurés. */
async function hourlyTraffic(ids: string[], now: Date) {
  const since = new Date(now.getTime() - 24 * HOUR).toISOString();
  const list = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const result = await getDb().execute<{ at: string; down: string | null; up: string | null }>(sql`
    with releve as (
      select s.router_id, (s.payload->>'at')::numeric as at,
        (select sum((l->>'rxMbps')::numeric) from jsonb_array_elements(s.payload->'links') l) as down,
        (select sum((l->>'txMbps')::numeric) from jsonb_array_elements(s.payload->'links') l) as up
      from router_traffic_samples s
      where s.router_id in (${list}) and s.measured_at > ${since}::timestamp
    ), heure as (
      select router_id, floor(at / ${HOUR}) * ${HOUR} as h, avg(down) as down, avg(up) as up
      from releve group by 1, 2
    )
    select h as at, sum(down) as down, sum(up) as up from heure group by 1 order by 1`);
  const n = (v: string | null) => (v === null ? null : Math.round(Number(v) * 10) / 10);
  return result.rows.map((r) => ({ at: Number(r.at), down: n(r.down), up: n(r.up) }));
}
