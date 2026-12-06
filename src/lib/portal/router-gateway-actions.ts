"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { isPortalGateway } from "./router-gateway";

/** Passerelle du portail d'une zone ("" = automatique). Admin seulement :
 * changer la passerelle = changer qui encaisse. */
export async function setRouterPortalGateway(
  routerId: string,
  gateway: string,
): Promise<{ ok: true } | { error: string }> {
  const session = await requireCapability("settings");
  if (!session) return { error: "Réservé aux administrateurs de l'organisation." };
  if (gateway !== "" && !isPortalGateway(gateway)) return { error: "Passerelle invalide." };

  const updated = await getDb()
    .update(routers)
    .set({ portalGateway: gateway || null })
    .where(and(eq(routers.id, routerId), eq(routers.orgId, session.orgId)))
    .returning({ id: routers.id });
  if (updated.length === 0) return { error: "Zone introuvable." };

  revalidatePath("/admin/settings/payment-gateways");
  return { ok: true };
}
