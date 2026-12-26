import { and, desc, eq } from "drizzle-orm";
import { requireCapability } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { routerBackups, routers } from "@/lib/db/schema";
import { decodeSnapshot } from "@/lib/mikrotik/router-backup";
import { scopeRoutersClause } from "@/lib/org/member-sites";

/** Dernière copie d'un routeur, en fichier lisible. Contient les codes des tickets : jamais mise en cache. */
export async function GET(request: Request) {
  const session = await requireCapability("routers");
  if (!session) return new Response("Accès refusé.", { status: 403 });
  const routerId = new URL(request.url).searchParams.get("router") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(routerId)) return new Response("Routeur introuvable.", { status: 404 });
  const [copy] = await getDb()
    .select({ payload: routerBackups.payload, name: routerBackups.routerName, at: routerBackups.createdAt })
    .from(routerBackups)
    .innerJoin(routers, eq(routers.id, routerBackups.routerId))
    .where(and(eq(routerBackups.routerId, routerId), eq(routerBackups.orgId, session.orgId), await scopeRoutersClause(session)))
    .orderBy(desc(routerBackups.createdAt))
    .limit(1);
  if (!copy) return new Response("Aucune copie de ce routeur.", { status: 404 });
  const file = `${copy.name.replace(/[^\w-]+/g, "-")}-${copy.at.toISOString().slice(0, 10)}.json`;
  return new Response(JSON.stringify(decodeSnapshot(copy.payload, session.orgId), null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${file}"`, "cache-control": "private, no-store" },
  });
}
