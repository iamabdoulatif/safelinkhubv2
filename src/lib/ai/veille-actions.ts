"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { nouraIncidents, routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { isRouterFix } from "@/lib/mikrotik/router-fixes";
import { GENRES, type Genre } from "./veille";

/** Un correctif vient d'aboutir : on le note sur l'incident qu'il vise, pour juger ensuite s'il l'a résolu. */
export async function noterCorrectif(routerId: string, correctif: string): Promise<void> {
  const session = await requireCapability("routers");
  if (!session || !isRouterFix(correctif)) return;
  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return;
  const vises = (Object.keys(GENRES) as Genre[]).filter((g) => (GENRES[g].correctifs as readonly string[]).includes(correctif));
  if (vises.length === 0) return;
  await db.update(nouraIncidents).set({ fix: correctif, fixedAt: new Date() })
    .where(and(eq(nouraIncidents.routerId, routerId), inArray(nouraIncidents.kind, vises), isNull(nouraIncidents.closedAt)));
}
