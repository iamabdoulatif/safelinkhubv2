import { and, eq, inArray } from "drizzle-orm";
import type { SessionPayload } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { routerBackups, routerRestoreJobs, routers } from "@/lib/db/schema";
import { scopeRoutersClause } from "@/lib/org/member-sites";

// L'appelant filtre aussi par organisation. Une sauvegarde orpheline est
// récupérable par les comptes non restreints, jamais rattachée à un site au hasard.
export async function backupScope(
  session: SessionPayload,
  column: typeof routerBackups.routerId | typeof routerRestoreJobs.targetRouterId,
) {
  const scope = await scopeRoutersClause(session);
  if (scope === undefined) return undefined;
  return inArray(column, getDb().select({ id: routers.id }).from(routers)
    .where(and(eq(routers.orgId, session.orgId), scope)));
}
