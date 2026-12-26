import { sql } from "drizzle-orm";
import { routers } from "@/lib/db/schema";

/** Champs exposés à l'app : jamais d'identifiants ni de mot de passe du routeur. */
export const ROUTER_FIELDS = {
  id: routers.id,
  name: routers.name,
  model: routers.model,
  status: routers.status,
  connectionMethod: routers.connectionMethod,
  tunnelIp: routers.tunnelIp,
  /** Coupé, le dernier compte relevé ne dit plus rien : personne n'est connecté. */
  activeUsers: sql<number>`case when ${routers.status} = 'online' then coalesce(${routers.activeUsers}, 0) else 0 end`.mapWith(routers.activeUsers),
  cpuLoad: routers.cpuLoad,
  memoryUsage: routers.memoryUsage,
  uptimeSeconds: routers.uptimeSeconds,
  /** Même règle que `dernierContact`, côté SQL. */
  lastSyncAt: sql<Date | null>`case when ${routers.status} = 'offline' then ${routers.offlineAlertedAt} else ${routers.lastSyncAt} end`.mapWith(routers.lastSyncAt),
};
