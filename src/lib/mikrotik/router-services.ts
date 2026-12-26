import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerMikhmonCloudInstances, type routerPortForwards, type routers } from "@/lib/db/schema";
import { getRelayPublicHost, relayWebUrl } from "./relay";
import { isWebAccessService } from "./remote-access-host";

export type RouterService = {
  id: "mikhmon" | "webfig" | "winbox" | "ssh";
  label: string;
  /** Adresse publique, null tant que l'accès n'est pas ouvert. */
  address: string | null;
  /** Page à ouvrir dans le navigateur ; Winbox et SSH n'en ont pas. */
  url: string | null;
  until: number | null;
};

const SERVICES = [
  ["mikhmon", "MikHmon"],
  ["webfig", "WebFig"],
  ["winbox", "Winbox"],
  ["ssh", "SSH"],
] as const;

/** Les accès d'un routeur, avec les mêmes adresses que la page Accès à distance. */
export async function listRouterServices(
  router: Pick<typeof routers.$inferSelect, "id" | "relayShard">,
  forwards: (typeof routerPortForwards.$inferSelect)[],
): Promise<RouterService[]> {
  const [cloud] = forwards.some((f) => f.service === "mikhmon")
    ? await getDb()
        .select({ domain: routerMikhmonCloudInstances.domain, localPort: routerMikhmonCloudInstances.localPort })
        .from(routerMikhmonCloudInstances)
        .where(and(eq(routerMikhmonCloudInstances.routerId, router.id), eq(routerMikhmonCloudInstances.status, "active")))
        .limit(1)
    : [];
  return SERVICES.map(([id, label]) => {
    const f = forwards.find((x) => x.service === id);
    if (!f) return { id, label, address: null, url: null, until: null };
    const url = !isWebAccessService(id)
      ? null
      : id === "mikhmon" && cloud?.localPort === f.targetPort
        ? `https://${cloud.domain}`
        : relayWebUrl(router.relayShard, f.publicPort);
    return { id, label, address: url ?? `${getRelayPublicHost(router.relayShard)}:${f.publicPort}`, url, until: f.expiresAt?.getTime() ?? null };
  });
}
