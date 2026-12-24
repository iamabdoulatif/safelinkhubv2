"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { apiGroupPolicyCommand } from "./router-audit-fixes";
import { PACKAGE_NAME, readUpdateState } from "./router-update";
import { launchRouterUpdateJob, tunnelTransport } from "./router-update-job";

/** Mise à jour RouterOS + firmware + paquets depuis le menu Maintenance (l'ex-agent local, en ligne). */

async function ownedRouter(routerId: string, session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  const [router] = await getDb().select().from(routers).where(eq(routers.id, routerId)).limit(1);
  return router && (router.orgId === session.orgId || isSuperAdmin(session.role)) ? router : null;
}

/** Versions, firmware et paquets du routeur, après une recherche de mise à jour. */
export async function getRouterUpdateState(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const router = await ownedRouter(routerId, session);
  if (!router) return { error: "Routeur introuvable." };
  try {
    const state = await readUpdateState(tunnelTransport(router));
    return { success: true as const, ...state, adminCommand: state.needsAdmin ? apiGroupPolicyCommand() : undefined };
  } catch (err) {
    return { error: `Routeur injoignable : ${err instanceof Error ? err.message : "erreur"}. Il doit être en ligne.` };
  }
}

export async function startRouterUpdateJob(routerId: string, options: { routeros: boolean; packages?: string[] }) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const router = await ownedRouter(routerId, session);
  if (!router) return { error: "Routeur introuvable." };
  const packages = options.packages;
  if (packages && (!Array.isArray(packages) || packages.length > 30 || !packages.every((p) => PACKAGE_NAME.test(p)))) {
    return { error: "Liste de paquets invalide." };
  }
  return launchRouterUpdateJob(router, { routeros: options.routeros === true, packages });
}
