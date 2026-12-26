import { and, asc, eq, isNull } from "drizzle-orm";
import { routerScopeForSession, scopeRoutersClause, scopeVouchersClause } from "@/lib/org/member-sites";
import { getDb } from "@/lib/db";
import {
  roamingGroupOffers,
  roamingGroupRouters,
  roamingGroups,
  roamingDeviceBindingRouters,
  roamingDeviceBindings,
  roamingProfiles,
  routers,
  vouchers,
} from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import { effectiveRoamingPrice } from "@/lib/roaming/pricing";
import { NAMED_USER_CASE } from "@/lib/roaming/provision";
import RoamingConsole from "./RoamingConsole";

export default async function RoamingPage() {
  const session = await getSession();
  const db = getDb();
  if (!session) {
    return <p className="text-sm text-ink-soft">Connectez-vous pour gérer vos groupes roaming.</p>;
  }

  const [groupRows, profileRows, offerRows, orgRouters, namedUsers, bindingRows] = await Promise.all([
    db
      .select({
        id: roamingGroups.id,
        name: roamingGroups.name,
        code: roamingGroups.code,
        active: roamingGroups.active,
        createdAt: roamingGroups.createdAt,
        routerId: routers.id,
        routerName: routers.name,
        routerStatus: routers.status,
        routerLat: routers.latitude,
        routerLng: routers.longitude,
      })
      .from(roamingGroups)
      .leftJoin(
        roamingGroupRouters,
        and(
          eq(roamingGroupRouters.groupId, roamingGroups.id),
          eq(roamingGroupRouters.orgId, session.orgId),
        ),
      )
      .leftJoin(
        routers,
        and(
          eq(roamingGroupRouters.routerId, routers.id),
          eq(routers.orgId, session.orgId),
          await scopeRoutersClause(session),
        ),
      )
      .where(eq(roamingGroups.orgId, session.orgId))
      .orderBy(asc(roamingGroups.name)),
    db
      .select({
        id: roamingProfiles.id,
        name: roamingProfiles.name,
        durationValue: roamingProfiles.durationValue,
        durationUnit: roamingProfiles.durationUnit,
        uploadMbps: roamingProfiles.uploadMbps,
        downloadMbps: roamingProfiles.downloadMbps,
        defaultPriceCents: roamingProfiles.defaultPriceCents,
        active: roamingProfiles.active,
      })
      .from(roamingProfiles)
      .where(eq(roamingProfiles.orgId, session.orgId))
      .orderBy(asc(roamingProfiles.durationValue)),
    db
      .select({
        id: roamingGroupOffers.id,
        groupId: roamingGroups.id,
        groupName: roamingGroups.name,
        groupCode: roamingGroups.code,
        groupActive: roamingGroups.active,
        profileId: roamingProfiles.id,
        profileName: roamingProfiles.name,
        defaultPriceCents: roamingProfiles.defaultPriceCents,
        priceOverrideCents: roamingGroupOffers.priceOverrideCents,
        active: roamingGroupOffers.active,
        profileActive: roamingProfiles.active,
      })
      .from(roamingGroupOffers)
      .innerJoin(roamingGroups, eq(roamingGroupOffers.groupId, roamingGroups.id))
      .innerJoin(roamingProfiles, eq(roamingGroupOffers.profileId, roamingProfiles.id))
      .where(
        and(
          eq(roamingGroupOffers.orgId, session.orgId),
          eq(roamingGroups.orgId, session.orgId),
          eq(roamingProfiles.orgId, session.orgId),
        ),
      )
      .orderBy(asc(roamingGroups.name), asc(roamingProfiles.durationValue)),
    db
      .select({ id: routers.id, name: routers.name, status: routers.status })
      .from(routers)
      .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
      .orderBy(asc(routers.name)),
    // Comptes NOMINATIFS (admins, techniciens) : ils se distinguent des tickets
    // vendus par leur useCase, et méritent leur propre liste — on ne cherche pas
    // « aroune » au milieu de 3 000 codes.
    db
      .select({
        id: vouchers.id,
        username: vouchers.username,
        status: vouchers.status,
        groupId: vouchers.roamingGroupId,
        profileName: vouchers.profileName,
        groupName: roamingGroups.name,
        note: vouchers.note,
        createdAt: vouchers.createdAt,
      })
      .from(vouchers)
      .leftJoin(roamingGroups, eq(vouchers.roamingGroupId, roamingGroups.id))
      .where(
        and(
          eq(vouchers.orgId, session.orgId),
          await scopeVouchersClause(session),
          eq(vouchers.useCase, NAMED_USER_CASE),
          isNull(vouchers.deletedAt),
        ),
      )
      .orderBy(asc(vouchers.username)),
    // L'état est détaillé par zone : il reste lisible pour l'administrateur
    // quand une liaison attend le retour d'un MikroTik.
    db
      .select({
        voucherId: roamingDeviceBindings.voucherId,
        macAddress: roamingDeviceBindings.macAddress,
        routerId: roamingDeviceBindingRouters.routerId,
        status: roamingDeviceBindingRouters.status,
        lastError: roamingDeviceBindingRouters.lastError,
        syncedAt: roamingDeviceBindingRouters.syncedAt,
        routerName: routers.name,
      })
      .from(roamingDeviceBindings)
      .innerJoin(
        roamingDeviceBindingRouters,
        eq(roamingDeviceBindingRouters.bindingId, roamingDeviceBindings.id),
      )
      .leftJoin(routers, eq(roamingDeviceBindingRouters.routerId, routers.id))
      .where(and(eq(roamingDeviceBindings.orgId, session.orgId), await scopeRoutersClause(session))),
  ]);

  const groupById = new Map<
    string,
    {
      id: string;
      name: string;
      code: string;
      active: boolean;
      routers: { id: string; name: string; status: string; lat: number | null; lng: number | null }[];
    }
  >();
  for (const row of groupRows) {
    const group = groupById.get(row.id) ?? {
      id: row.id,
      name: row.name,
      code: row.code,
      active: row.active,
      routers: [],
    };
    if (row.routerId && row.routerName) {
      group.routers.push({
        id: row.routerId,
        name: row.routerName,
        status: row.routerStatus ?? "offline",
        // numeric → chaîne côté pg : convertie ici pour la carte.
        lat: row.routerLat === null ? null : Number(row.routerLat),
        lng: row.routerLng === null ? null : Number(row.routerLng),
      });
    }
    groupById.set(row.id, group);
  }

  // Un groupe sans aucune zone des sites du membre ne le concerne pas.
  if ((await routerScopeForSession(session)).restricted) {
    for (const [id, group] of groupById) if (group.routers.length === 0) groupById.delete(id);
  }

  const deviceByVoucher = new Map<
    string,
    {
      macAddress: string;
      syncedZones: number;
      totalZones: number;
      pendingZones: { name: string; status: "PENDING" | "SYNCED" | "ERROR"; error: string | null }[];
      zones: { name: string; status: "PENDING" | "SYNCED" | "ERROR"; syncedAt: string | null; error: string | null }[];
    }
  >();
  for (const row of bindingRows) {
    const device = deviceByVoucher.get(row.voucherId) ?? {
      macAddress: row.macAddress,
      syncedZones: 0,
      totalZones: 0,
      pendingZones: [],
      zones: [],
    };
    device.totalZones += 1;
    device.zones.push({
      name: row.routerName ?? "Zone supprimée",
      status: row.status,
      syncedAt: row.syncedAt?.toISOString() ?? null,
      error: row.lastError,
    });
    if (row.status === "SYNCED") device.syncedZones += 1;
    else {
      device.pendingZones.push({
        name: row.routerName ?? "Zone supprimée",
        status: row.status,
        error: row.lastError,
      });
    }
    deviceByVoucher.set(row.voucherId, device);
  }

  return (
    <RoamingConsole
      groups={[...groupById.values()]}
      profiles={profileRows}
      offers={offerRows.filter((offer) => groupById.has(offer.groupId)).map((offer) => ({
        ...offer,
        effectivePriceCents: effectiveRoamingPrice(offer.defaultPriceCents, offer.priceOverrideCents),
      }))}
      routers={orgRouters}
      namedUsers={namedUsers.map((user) => ({
        ...user,
        createdAt: user.createdAt.toISOString(),
        device: deviceByVoucher.get(user.id) ?? null,
      }))}
    />
  );
}
