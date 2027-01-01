"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { getOrgDial } from "@/lib/portal/org-dial";
import type { RouterOSClient } from "./client";
import { connectToRouter } from "./router-sync";
import { repairClock, repairNat, setWifiCountry, type SettingResult } from "./router-settings";

async function onRouter(routerId: string, work: (client: RouterOSClient, orgId: string) => Promise<SettingResult>): Promise<SettingResult> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const [router] = await getDb().select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };
  const client = await connectToRouter(router).catch(() => null);
  if (!client) return { error: "Routeur injoignable (doit être en ligne)." };
  try {
    return await work(client, router.orgId);
  } catch (err) {
    return { error: err instanceof Error ? `Le routeur a refusé : ${err.message}` : "Le routeur a refusé." };
  } finally {
    client.close();
    revalidatePath(`/admin/router/${routerId}`);
  }
}

export async function repairRouterNat(routerId: string) {
  return onRouter(routerId, repairNat);
}

export async function repairRouterClock(routerId: string) {
  return onRouter(routerId, async (client, orgId) => repairClock(client, (await getOrgDial(orgId)).iso2));
}

/** Sans pays : celui du propriétaire du routeur. */
export async function setRouterWifiCountry(routerId: string, iso2?: string) {
  return onRouter(routerId, async (client, orgId) => setWifiCountry(client, typeof iso2 === "string" ? iso2 : (await getOrgDial(orgId)).iso2));
}
