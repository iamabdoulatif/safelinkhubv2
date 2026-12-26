// Ouverture d'un accès distant, SANS contrôle de droits. Volontairement hors
// d'un fichier « use server » : exportée de là, elle deviendrait appelable par
// n'importe qui. Les appelants autorisent d'abord.

import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerPortForwards, routers } from "@/lib/db/schema";
import { getVpnQuotaStatus } from "@/lib/billing/vpn-quota";
import { getRouterVpnQuotaFields } from "@/lib/billing/router-vpn-quota";
import { allocatePortForward, getRelayPublicHost, publishWebForwards } from "./relay";
import { isWebAccessService } from "./remote-access-host";
import { connectToRouter } from "./router-sync";
import type { RouterOSClient } from "./client";
import { ensureMikhmonTunnelAccess } from "./mikhmon-tunnel-access";
import { ensureSshTunnelAccess } from "./ssh-tunnel-access";
import { getPortForwardTargetPort } from "./port-forward-rules";
import { BILLING_PERIOD_MONTHS, type BillingPeriod } from "./billing-plans";
import { ensureCloudMikhmonInstance } from "./mikhmon-cloud";
import { resolveMikhmonCloudTunnel } from "./mikhmon-cloud-activation";
import { supportsContainersFor } from "./device-catalog";

export type MikhmonAddressMode = "relay" | "cloud";

/* File d'attente par (routeur, service) : l'ouverture automatique et un clic
   simultané ne doivent pas consommer deux fois le même paiement. Sur globalThis
   car Next charge ce module une fois par paquet serveur.
   ponytail: verrou d'un seul processus (un seul conteneur en production) ;
   passer à un verrou Postgres si l'app tourne en plusieurs exemplaires. */
const queues = ((globalThis as { __slhForwardQueues?: Map<string, Promise<unknown>> }).__slhForwardQueues ??= new Map());

export function withForwardLock<T>(routerId: string, service: string, run: () => Promise<T>): Promise<T> {
  const key = `${routerId}:${service}`;
  const result = (queues.get(key) ?? Promise.resolve()).then(run, run);
  queues.set(key, result);
  const release = () => { if (queues.get(key) === result) queues.delete(key); };
  result.then(release, release);
  return result;
}

export function expiresAtFor(period: BillingPeriod, from = new Date()): Date {
  const date = new Date(from);
  date.setMonth(date.getMonth() + BILLING_PERIOD_MONTHS[period]);
  return date;
}

/** Core allocation logic. Callers are responsible for authorizing first. */
export async function openForwardForRouter(
  routerId: string,
  service: string,
  billingPeriod: BillingPeriod = "monthly",
  isSuperAdminSession = false,
  expiresAtOverride: Date | null = null,
  billingPeriodLabel: string | null = null,
  edition: "v6" | "v7" = "v7",
  slug?: string,
  mikhmonMode: MikhmonAddressMode = "cloud",
) {
  const targetPort = getPortForwardTargetPort(service);
  if (!targetPort) return { error: "Unknown service." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router) {
    return { error: "Router not found." };
  }
  const tunnelIp = router.tunnelIp;
  /* Deux adresses possibles pour MikHmon. « relay » sert le MikHmon du
     conteneur du routeur par le relais (sX.safelinkhub.io:port), comme avant
     MikHmon Online ; « cloud » l'héberge sur le relais sous un sous-domaine
     dédié — seule voie pour un routeur sans conteneur (RB951, pas d'USB). */
  const isCloudMikhmon = service === "mikhmon" && mikhmonMode === "cloud";
  if (service === "mikhmon" && !isCloudMikhmon &&
      supportsContainersFor(router.supportsContainers, router.model) === false) {
    return {
      error: "Ce routeur ne peut pas faire tourner de conteneur : choisissez le sous-domaine dédié.",
    };
  }
  const cloudTunnel = isCloudMikhmon
    ? resolveMikhmonCloudTunnel(router.connectionMethod, tunnelIp)
    : null;
  if (isCloudMikhmon && !cloudTunnel?.ready) {
    return {
      error: "Le routeur doit avoir un tunnel WireGuard, OpenVPN ou L2TP actif pour activer MikHmon Online.",
    };
  }
  if (!tunnelIp || (!isCloudMikhmon && router.connectionMethod === "direct")) {
    return {
      error: "Le routeur doit être connecté via WireGuard ou OpenVPN pour activer l'accès direct.",
    };
  }

  /* MikHmon Online (cloud) ne crée aucun Container, VETH ni règle NAT sur le
     routeur : l'instance vit sur le relais. */
  if (isCloudMikhmon) {
    let cloud;
    try {
      cloud = await ensureCloudMikhmonInstance(router, edition, slug);
    } catch (err) {
      return {
        error:
          err instanceof Error
            ? `Cloud MikHmon could not be provisioned: ${err.message}`
            : "Cloud MikHmon could not be provisioned.",
      };
    }

    /* Un accès local MikHmon (8089) peut déjà exister sur un routeur avec
       Container. Seul le port réservé par l'instance cloud identifie son
       enregistrement comptable : ne jamais court-circuiter sur le service
       seul, sinon ce lien local empêcherait le déploiement hébergé. */
    const [existingCloudForward] = await db
      .select()
      .from(routerPortForwards)
      .where(
        and(
          eq(routerPortForwards.routerId, routerId),
          eq(routerPortForwards.service, service),
          eq(routerPortForwards.targetPort, cloud.localPort),
          eq(routerPortForwards.status, "active"),
        ),
      )
      .limit(1);
    if (existingCloudForward) {
      return {
        success: true,
        publicPort: existingCloudForward.publicPort,
        relayHost: getRelayPublicHost(router.relayShard),
        cloudDomain: cloud.domain,
        created: false as const,
      };
    }

    const [forward] = await db
      .insert(routerPortForwards)
      .values({
        routerId,
        service,
        // These values preserve the existing billing/access-record contract.
        // The port is loopback-only on the VPS and is never passed to the
        // public relay DNAT allocator.
        targetPort: cloud.localPort,
        publicPort: cloud.localPort,
        tunnelIp,
        status: "active",
        billingPeriod: billingPeriodLabel ?? billingPeriod,
        expiresAt: expiresAtOverride ?? expiresAtFor(billingPeriod),
      })
      .returning();

    return {
      success: true,
      publicPort: forward.publicPort,
      relayHost: getRelayPublicHost(router.relayShard),
      cloudDomain: cloud.domain,
      created: true as const,
      forwardId: forward.id,
    };
  }

  const existing = await db
    .select()
    .from(routerPortForwards)
    .where(
      and(
        eq(routerPortForwards.routerId, routerId),
        eq(routerPortForwards.service, service),
        // Une instance MikHmon cloud partage le service, pas le port cible.
        eq(routerPortForwards.targetPort, targetPort),
        eq(routerPortForwards.status, "active"),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    return {
      success: true,
      publicPort: existing[0].publicPort,
      relayHost: getRelayPublicHost(router.relayShard),
      created: false as const,
    };
  }

  if (service === "mikhmon" || service === "ssh") {
    const prepareRouter = async (timeoutMs?: number, attempts?: number) => {
      let client: RouterOSClient | null = null;
      try {
        client = await connectToRouter(router, timeoutMs, attempts);
        if (service === "mikhmon") await ensureMikhmonTunnelAccess(client);
        if (service === "ssh") await ensureSshTunnelAccess(client, [], router.username ?? undefined);
      } finally {
        client?.close();
      }
    };
    try {
      // UN essai court : trois essais de 20 s faisaient tourner l'interrupteur
      // plus d'une minute quand le routeur tardait à répondre.
      await prepareRouter(8000, 1);
    } catch {
      // Le port est ouvert quand même ; les réglages du routeur sont repris en
      // arrière-plan, avec tous les essais, sans faire attendre l'exploitant.
      after(() =>
        prepareRouter().catch((err) =>
          console.warn("[port-forward] préparation du routeur impossible", { routerId, service, error: String(err) }),
        ),
      );
    }
  }

  let publicPort: number;
  try {
    const result = await allocatePortForward(
      tunnelIp,
      targetPort,
      router.relayShard,
      isWebAccessService(service),
    );
    publicPort = result.publicPort;
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Could not allocate port forward: ${err.message}`
          : "Could not allocate port forward.",
    };
  }

  // An org the superadmin has granted unlimited VPN quota never actually
  // expires, however the access was activated (manual toggle or the
  // auto-enable that fires right after a fresh install) — store no expiry
  // so this isn't just a display quirk: anything that later enforces
  // expiresAt also sees it as never-expiring.
  const quotaFields = await getRouterVpnQuotaFields(routerId, router.orgId);
  const isUnlimited = isSuperAdminSession || getVpnQuotaStatus(quotaFields).unlimited;

  const [forward] = await db
    .insert(routerPortForwards)
    .values({
      routerId,
      service,
      targetPort,
      publicPort,
      tunnelIp,
      status: "active",
      billingPeriod: billingPeriodLabel ?? billingPeriod,
      expiresAt: isUnlimited ? null : expiresAtOverride ?? expiresAtFor(billingPeriod),
    })
    .returning();

  if (isWebAccessService(service)) await publishWebForwards();

  return {
    success: true,
    publicPort,
    relayHost: getRelayPublicHost(router.relayShard),
    created: true as const,
    forwardId: forward.id,
  };
}
