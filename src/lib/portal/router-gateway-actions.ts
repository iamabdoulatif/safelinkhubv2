"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { isPortalGateway } from "./router-gateway";

/** Passerelle du portail de plusieurs zones d'un coup ("" = automatique).
 * Admin seulement : changer la passerelle = changer qui encaisse. */
export async function setRoutersPortalGateway(
  routerIds: string[],
  gateway: string,
): Promise<{ ok: true; count: number } | { error: string }> {
  const session = await requireCapability("settings");
  if (!session) return { error: "Réservé aux administrateurs de l'organisation." };
  if (gateway !== "" && !isPortalGateway(gateway)) return { error: "Passerelle invalide." };
  const ids = Array.isArray(routerIds)
    ? [...new Set(routerIds.filter((id): id is string => typeof id === "string"))]
    : [];
  if (ids.length === 0) return { error: "Aucune zone sélectionnée." };
  if (ids.length > 1000) return { error: "Trop de zones à la fois." };

  const updated = await getDb()
    .update(routers)
    .set({ portalGateway: gateway || null })
    .where(and(inArray(routers.id, ids), eq(routers.orgId, session.orgId)))
    .returning({ id: routers.id });
  if (updated.length === 0) return { error: "Zones introuvables." };

  revalidatePath("/admin/settings/payment-gateways");
  return { ok: true, count: updated.length };
}
