// Fermeture des accès distants arrivés à leur date de fin. Appelé par le cron
// voucher-expiry-sync (toutes les 2 min) : pas de nouvelle entrée de crontab.

import { and, asc, eq, lt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerMikhmonCloudInstances, routerPortForwards, routers } from "@/lib/db/schema";
import { getVpnQuotaStatus, type VpnQuotaStatus } from "@/lib/billing/vpn-quota";
import { getRouterVpnQuotaFields } from "@/lib/billing/router-vpn-quota";
import { revokePortForward } from "@/lib/mikrotik/relay";
import { stopCloudMikhmonInstance } from "@/lib/mikrotik/mikhmon-cloud";
import { isWebAccessService } from "@/lib/mikrotik/remote-access-host";
import { findUsableRemoteAccessGrant } from "./grants";

/**
 * Un accès expiré encore couvert GRATUITEMENT n'est pas fermé : sa date suit
 * la couverture. Renvoie null (illimité), la nouvelle date de fin, ou
 * undefined (rien ne le couvre : on ferme). La date de l'accès n'est pas
 * resynchronisée quand le superadmin prolonge un quota : c'est ici qu'elle
 * rattrape.
 */
export function stillCoveredUntil(quota: VpnQuotaStatus, grantExpiresAt: Date | null): Date | null | undefined {
  if (quota.unlimited) return null;
  if (quota.free && quota.expiresAt) return quota.expiresAt;
  return grantExpiresAt ?? undefined;
}

// ponytail: 20 accès par passage (toutes les 2 min) pour ménager le relais ;
// un relais injoignable laisse les mêmes lignes en tête, elles repassent.
export async function closeExpiredRemoteAccess(now = new Date(), limit = 20) {
  const db = getDb();
  const expired = await db
    .select({ forward: routerPortForwards, orgId: routers.orgId })
    .from(routerPortForwards)
    .innerJoin(routers, eq(routers.id, routerPortForwards.routerId))
    .where(and(eq(routerPortForwards.status, "active"), lt(routerPortForwards.expiresAt, now)))
    .orderBy(asc(routerPortForwards.expiresAt))
    .limit(limit);

  let closed = 0, extended = 0, failed = 0;
  for (const { forward, orgId } of expired) {
    const quota = getVpnQuotaStatus(await getRouterVpnQuotaFields(forward.routerId, orgId), now);
    const grant = await findUsableRemoteAccessGrant(orgId, forward.routerId, forward.service);
    const until = stillCoveredUntil(quota, grant?.expiresAt ?? null);
    if (until !== undefined) {
      await db.update(routerPortForwards).set({ expiresAt: until }).where(eq(routerPortForwards.id, forward.id));
      extended++;
      continue;
    }
    try {
      const [cloud] = forward.service === "mikhmon"
        ? await db
            .select({ localPort: routerMikhmonCloudInstances.localPort })
            .from(routerMikhmonCloudInstances)
            .where(eq(routerMikhmonCloudInstances.routerId, forward.routerId))
            .limit(1)
        : [];
      // MikHmon hébergé : ARRÊTÉ, pas supprimé — le rachat le remet en marche
      // sur le même sous-domaine, avec ses réglages.
      if (cloud && cloud.localPort === forward.targetPort) await stopCloudMikhmonInstance(forward.routerId);
      else await revokePortForward(forward.tunnelIp, forward.targetPort, forward.publicPort, isWebAccessService(forward.service));
      await db.delete(routerPortForwards).where(eq(routerPortForwards.id, forward.id));
      closed++;
    } catch {
      failed++;
    }
  }
  return { closed, extended, failed };
}
