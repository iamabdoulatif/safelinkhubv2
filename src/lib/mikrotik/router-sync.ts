import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { packages, routerMikhmonCloudInstances, routers, routerPortForwards } from "@/lib/db/schema";
import { decryptSecret } from "./crypto";
import {
  openRouterTunnelWithRetry,
  ensureRouterPortForwards,
  getWireGuardPeerLatestHandshake,
  hasFreshWireGuardHandshake,
} from "./relay";
import { reconcileWalledGardenOnce } from "./walled-garden";
import { reconcileHardeningOnce } from "./hardening-sync";
import { reconcileMikhmonAutoUpdate } from "./mikhmon-auto-update";
import { reconcilePortalFlowOnce } from "./portal-flow-sync";
import { updateRouterUsage } from "./link-usage-reader";
import { getOrgWalledGardenDisabledHosts } from "./walled-garden-config";
import { ensureHotspotLoginByCode } from "./hotspot-login-mode";
import { persistRouterLoginHost } from "@/lib/portal/router-login-url";
import { notifyRouterWentOffline } from "./router-offline-alert";
import { enforceRouterSerialOnSync } from "./router-serial-lock";
import { getAppUrl } from "@/lib/net/app-url";
import { RouterOSClient } from "./client";
import { ensureMikhmonTunnelAccess } from "./mikhmon-tunnel-access";
import { ensureMikhmonLocalAccess } from "./mikhmon-local-access";
import { repairBrokenMikhmonContainer } from "./mikhmon-flash";
import { SESSION_A_REPOSER } from "./mikhmon-session-repost";
import { ensureSshTunnelAccess } from "./ssh-tunnel-access";
import { isWebAccessService } from "./remote-access-host";
import { shouldRepairRouterMikhmon } from "./mikhmon-online-access";
import { isTunnelMethod } from "./tunnel-methods";
import { primarySsid, readWifiState } from "./wifi-compat";

type RouterRow = typeof routers.$inferSelect;

// Nom du WiFi diffusé (routers.wifi_ssid, imprimé sur les tickets) : relu au
// plus une fois par heure, et à chaque retour en ligne, pour suivre un
// renommage sans alourdir le cron de santé (budget serré).
// ponytail: horloge en mémoire, remise à zéro au redéploiement (une relecture
// de plus) ; colonne horodatée si l'app tourne un jour sur plusieurs instances.
const SSID_READ_EVERY_MS = 60 * 60 * 1000;
const ssidReadAt = new Map<string, number>();
const PLANS_READ_EVERY_MS = 15 * 60 * 1000;
const plansReadAt = new Map<string, number>();
/** Re-création automatique d'un conteneur MikHmon cassé : au plus une par demi-heure. */
const MIKHMON_RECREATE_EVERY_MS = 30 * 60 * 1000;
const mikhmonRecreatedAt = new Map<string, number>();

/**
 * A RouterOS API refresh includes several stats calls and may fail while the
 * hotspot is under load.  Do not overwrite a recent WireGuard transport
 * handshake with "offline" in that case: the tunnel is demonstrably alive.
 */
async function keepVpnRouterOnlineWhenHandshakeIsFresh(router: RouterRow): Promise<boolean> {
  if (router.connectionMethod !== "vpn" || !router.wgPeerPublicKey) return false;

  const latestHandshakeAtMs = await getWireGuardPeerLatestHandshake(router.wgPeerPublicKey).catch(
    () => null,
  );
  if (!hasFreshWireGuardHandshake(latestHandshakeAtMs)) return false;

  await getDb()
    .update(routers)
    .set({ status: "online", offlineAlertedAt: null })
    .where(eq(routers.id, router.id));
  return true;
}

export async function connectToRouter(
  router: RouterRow,
  timeoutMs = 20000,
  maxAttempts = 3,
): Promise<RouterOSClient> {
  if (!router.host || !router.username || !router.passwordEncrypted) {
    throw new Error("Router is missing connection details.");
  }
  const password = decryptSecret(router.passwordEncrypted);
  const client = new RouterOSClient();

  if (isTunnelMethod(router.connectionMethod)) {
    const tunnel = await openRouterTunnelWithRetry(
      router.host,
      router.apiPort ?? 8728,
      timeoutMs,
      maxAttempts,
    );
    await client.connectViaStream(tunnel.stream, router.username, password, timeoutMs);
  } else {
    await client.connect(router.host, router.apiPort ?? 8728, router.username, password, timeoutMs);
  }
  return client;
}

function parseUptimeToSeconds(uptime: string): number {
  const regex = /(\d+)(w|d|h|m|s)/g;
  const unitSeconds: Record<string, number> = {
    w: 7 * 24 * 3600,
    d: 24 * 3600,
    h: 3600,
    m: 60,
    s: 1,
  };
  let total = 0;
  let match;
  while ((match = regex.exec(uptime)) !== null) {
    total += Number(match[1]) * unitSeconds[match[2]];
  }
  return total;
}

export async function syncRouterStats(
  routerId: string,
  opts: { timeoutMs?: number; markOfflineOnFailure?: boolean; maxAttempts?: number } = {},
) {
  const markOfflineOnFailure = opts.markOfflineOnFailure ?? true;
  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);

  if (!router) return { success: false, error: "Router not found." };
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { success: false, error: "Router is missing connection details." };
  }

  // Routers already known to be offline get a cheaper probe than online ones —
  // no point waiting 60+ seconds on something that is genuinely unreachable.
  // But the budget still has to fit a SUCCESS: opening the relay tunnel takes
  // ~0.3–6s when everything is healthy and intermittently stalls out, so a
  // single 5s attempt could not even outlast a normal handshake. An offline
  // router that had come back therefore kept failing its only probe and stayed
  // marked offline for good, while an install (3 attempts) connected fine —
  // exactly the "joignable mais affiché offline" case. Two attempts at 10s
  // clear a healthy tunnel with room to spare and still bail out fast.
  const isKnownOffline = router.status === "offline";
  const timeoutMs = opts.timeoutMs ?? (isKnownOffline ? 10000 : 20000);
  const maxAttempts = opts.maxAttempts ?? (isKnownOffline ? 2 : 3);

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, timeoutMs, maxAttempts);
  } catch (err) {
    if (markOfflineOnFailure) {
      if (await keepVpnRouterOnlineWhenHandshakeIsFresh(router)) {
        return {
          success: false,
          error:
            "Sync failed: l'API MikroTik est momentanément indisponible, mais le tunnel WireGuard est actif.",
        };
      }
      await db
        .update(routers)
        .set({ status: "offline", lastSyncAt: new Date() })
        .where(eq(routers.id, routerId));
      // Alerte e-mail aux admins si le routeur ÉTAIT en ligne (chute réelle) —
      // détaché, best-effort, dédoublonné (voir notifyRouterWentOffline).
      void notifyRouterWentOffline(routerId, router.status);
    }
    return {
      success: false,
      error: err instanceof Error ? `Sync failed: ${err.message}` : "Sync failed.",
    };
  }

  try {
    const [resource] = await client.talk(["/system/resource/print"], timeoutMs);
    const [identityRow] = await client.talk(["/system/identity/print"], timeoutMs);
    const activeUsers = await client.talk(["/ip/hotspot/active/print"], timeoutMs);

    const uptimeSeconds = parseUptimeToSeconds(resource?.uptime ?? "0s");
    const cpuLoad = Number(resource?.["cpu-load"] ?? 0);
    const totalMem = Number(resource?.["total-memory"] ?? 0);
    const freeMem = Number(resource?.["free-memory"] ?? 0);
    const memoryUsage =
      totalMem > 0 ? (((totalMem - freeMem) / totalMem) * 100).toFixed(2) : "0";

    // Captured before we flip the row to "online" below, so the relay-side
    // reconciliation further down can tell a genuine reconnect (or first-ever
    // successful sync) apart from a routine refresh of an already-online router.
    const wasOffline = router.status !== "online";

    // Verrou de série sur TOUS les chemins de mise en service (auto-setup,
    // install VPN/OpenVPN, liaison) : un MikroTik rattaché à un compte ne peut
    // pas être remis en service pour un AUTRE. Armé ici au 1er passage online ;
    // refuse (garde le routeur hors-ligne) si son SN est déjà rattaché ailleurs.
    // Défensif : SN illisible / aléa → autorise (voir enforceRouterSerialOnSync).
    const serialGuard = await enforceRouterSerialOnSync(client, routerId, router.orgId).catch(
      () => ({ ok: true }) as const,
    );
    if (!serialGuard.ok) {
      await db
        .update(routers)
        .set({ status: "offline", lastSyncAt: new Date(), serialBlocked: serialGuard.serial })
        .where(eq(routers.id, routerId));
      client.close();
      console.warn(
        JSON.stringify({
          level: "warn",
          msg: "router serial locked to another account — kept offline",
          routerId,
          serial: serialGuard.serial,
        }),
      );
      return {
        success: false,
        error: `Ce MikroTik (série ${serialGuard.serial}) est déjà rattaché à un autre compte. Contactez le support.`,
        serialBlocked: serialGuard.serial,
      };
    }

    await db
      .update(routers)
      .set({
        status: "online",
        serialBlocked: null,
        model: resource?.["board-name"] ?? router.model,
        name: identityRow?.name || router.name,
        lastSyncAt: new Date(),
        uptimeSeconds,
        cpuLoad,
        memoryUsage,
        activeUsers: activeUsers.length,
        // Retour en ligne : réarme l'alerte pour le PROCHAIN épisode hors ligne.
        offlineAlertedAt: null,
      })
      .where(eq(routers.id, routerId));

    if (wasOffline || Date.now() - (ssidReadAt.get(routerId) ?? 0) > SSID_READ_EVERY_MS) {
      ssidReadAt.set(routerId, Date.now());
      try {
        // Écrit seulement s'il change ; sans radio, la valeur connue reste.
        const ssid = primarySsid(await readWifiState(client, timeoutMs));
        if (ssid && ssid !== router.wifiSsid) {
          await db.update(routers).set({ wifiSsid: ssid }).where(eq(routers.id, routerId));
        }
      } catch {
        // Non-fatal : relu au prochain créneau.
      }
    }

    // Forfaits créés dans MikHmon après l'installation : repris seuls, le portail
    // les lit en direct. Pas sur un routeur d'avant cette reprise (null), ni sur
    // un routeur sans forfait à lui, qui vend les forfaits communs.
    if (
      router.hotspotPlansSeen !== null &&
      (wasOffline || Date.now() - (plansReadAt.get(routerId) ?? 0) > PLANS_READ_EVERY_MS)
    ) {
      plansReadAt.set(routerId, Date.now());
      try {
        const [own] = await db
          .select({ id: packages.id })
          .from(packages)
          .where(eq(packages.routerId, routerId))
          .limit(1);
        if (own) {
          const { importRouterHotspotPlans } = await import("./hotspot-profile-import");
          const { imported } = await importRouterHotspotPlans(client, routerId, router.orgId, timeoutMs);
          if (imported.length > 0) console.info("[forfaits] %s : %d repris de MikHmon", router.name, imported.length);
        }
      } catch {
        // Non-fatal : relu au prochain créneau.
      }
    }

    // Quel téléphone utilise quel ticket : Noura s'en sert pour rendre un ticket
    // déconnecté. Les sessions viennent d'être lues, seuls les baux s'ajoutent.
    try {
      const { noterAppareils } = await import("@/lib/portal/carnet-appareils");
      await noterAppareils(client, routerId, activeUsers, timeoutMs);
    } catch {
      // Non-fatal : relevé au prochain passage.
    }

    // Retour en ligne : les comptes roaming qui avaient mémorisé un appareil
    // pendant cette indisponibilité sont posés maintenant, sur la connexion API
    // déjà ouverte. L'import dynamique évite un cycle de chargement avec le
    // module roaming, qui utilise lui-même connectToRouter hors health-check.
    if (wasOffline) {
      try {
        const { retryPendingRoamingBindingsForRouter } = await import("@/lib/roaming/pending-binding-retry");
        await retryPendingRoamingBindingsForRouter(routerId, { currentRouterClient: client });
      } catch {
        // Une liaison roaming défaillante ne doit jamais rendre le health-check
        // du routeur défaillant : elle restera en attente pour la prochaine sonde.
      }
    }

    // Le portail s'affiche-t-il encore ? Le journal du hotspot porte la
    // signature d'un proxy DNS mort (nouveaux appareils, aucun formulaire) ;
    // la veille relance alors le serveur hotspot elle-même, avec un débounce
    // de six heures. Sur la connexion déjà ouverte, best-effort : voir
    // hotspot-portal-watch.ts. L'import dynamique évite un cycle.
    try {
      const { watchHotspotPortal } = await import("./hotspot-portal-watch");
      await watchHotspotPortal(client, {
        id: routerId,
        name: router.name,
        orgId: router.orgId,
        portalRepairedAt: router.portalRepairedAt ?? null,
      });
    } catch {
      // Une veille défaillante ne doit jamais rendre le health-check défaillant.
    }

    // Re-apply tunnel-only service repairs if active forwards exist — NAT,
    // firewall allow rules, or legacy Docker bridge cleanup may have been
    // skipped when a forward was first enabled because the router was
    // offline at that time. Repairs are idempotent, so they are safe to call
    // on every successful sync.
    const [activeManagedForwards, cloudInstances] = await Promise.all([
      db
        .select({
          service: routerPortForwards.service,
          targetPort: routerPortForwards.targetPort,
          publicPort: routerPortForwards.publicPort,
        })
        .from(routerPortForwards)
        .where(
          and(
            eq(routerPortForwards.routerId, routerId),
            eq(routerPortForwards.status, "active"),
          ),
        ),
      db
        .select({ id: routerMikhmonCloudInstances.id })
        .from(routerMikhmonCloudInstances)
        .where(
          and(
            eq(routerMikhmonCloudInstances.routerId, routerId),
            eq(routerMikhmonCloudInstances.status, "active"),
          ),
        )
        .limit(1),
    ]);
    const hasCloudMikhmon = cloudInstances.length > 0;
    const activeServices = new Set(activeManagedForwards.map((forward) => forward.service));
    if (shouldRepairRouterMikhmon("mikhmon", hasCloudMikhmon) && activeServices.has("mikhmon")) {
      try {
        await ensureMikhmonTunnelAccess(client);
        // Un conteneur en échec d'extraction ne se répare jamais seul et
        // laisse l'accès distant muet. Le constater à chaque synchronisation
        // sans rien faire, c'est attendre qu'un exploitant tombe sur le bon
        // bouton — ce qui n'arrive pas.
        const repair = await repairBrokenMikhmonContainer(
          client,
          undefined,
          Date.now() - (mikhmonRecreatedAt.get(routerId) ?? 0) > MIKHMON_RECREATE_EVERY_MS,
        );
        if (repair.recreated) {
          // Un conteneur neuf n'a plus de session : reposée dès qu'il tourne
          // (reconcileMikhmonAutoUpdate, plus bas).
          mikhmonRecreatedAt.set(routerId, Date.now());
          await db.update(routers).set({ mikhmonSessionAt: SESSION_A_REPOSER }).where(eq(routers.id, routerId));
        }
        if (repair.repaired) {
          console.warn("[mikhmon:auto-repair]", { router: router.name, reason: repair.reason });
        }
      } catch {
        // Non-fatal — the port forward on the relay side is still valid,
        // and the NAT rule will be retried on the next successful sync.
      }
    }
    // Accès LOCAL MikHmon (http://<passerelle>:8087 depuis le Wi-Fi). Sur les
    // routeurs posés HORS auto-setup le walled-garden du hotspot est vide : un
    // client non authentifié qui tape 10.0.0.1:8087 est rejeté/renvoyé au portail
    // au lieu d'atteindre MikHmon (diagnostiqué sur MAMBA-WIFI, walled-garden
    // vide, saut hotspot AVANT le dst-nat 8087). On réconcilie le dst-nat + les
    // deux accepts walled-garden UNE fois par routeur (mikhmonLocalAccessAt) :
    // la correction devient ainsi globale sur tout le parc sans clic sur le
    // bouton de flotte, sans rejouer ~7 appels API à chaque sync. Idempotent,
    // best-effort ; ensureMikhmonLocalAccess ne pose rien sans hotspot ni
    // conteneur. On ne marque « traité » que si un hotspot existe, pour qu'un
    // routeur qui en gagne un plus tard soit couvert au passage suivant.
    if (!router.mikhmonLocalAccessAt) {
      try {
        const local = await ensureMikhmonLocalAccess(client);
        if (local.gateway) {
          await db
            .update(routers)
            .set({ mikhmonLocalAccessAt: new Date() })
            .where(eq(routers.id, routerId));
        }
      } catch {
        // Non-fatal — retenté à la prochaine synchro réussie.
      }
    }
    if (activeServices.has("ssh")) {
      try {
        await ensureSshTunnelAccess(client, [], router.username ?? undefined);
      } catch {
        // Non-fatal — the public forward on the relay side is still valid,
        // and the SSH/SFTP input allow rule will be retried on the next sync.
      }
    }

    // Relay-side reconciliation on reconnect: the two repairs above fix the
    // *router* end (NAT/firewall), but the *relay* end — the public
    // publicPort→tunnelIp:targetPort DNAT — is lost if the relay rebooted or
    // its iptables state was flushed while the router was away, leaving every
    // "active" forward dead despite a healthy tunnel. Re-assert them at their
    // recorded ports (idempotent, so a no-op when still present). Gated on
    // wasOffline so an already-online router's routine refreshes don't fire an
    // SSH round-trip to the relay every time.
    const relayManagedForwards = hasCloudMikhmon
      ? activeManagedForwards.filter((forward) => forward.service !== "mikhmon")
      : activeManagedForwards;
    if (wasOffline && router.tunnelIp && relayManagedForwards.length > 0) {
      try {
        await ensureRouterPortForwards(
          router.tunnelIp,
          relayManagedForwards.map((forward) => ({
            targetPort: forward.targetPort,
            publicPort: forward.publicPort,
            tlsTerminated: isWebAccessService(forward.service),
          })),
        );
      } catch {
        // Non-fatal — retried on the next reconnect; the router is online
        // regardless, and direct-tunnel access (WireGuard/OpenVPN) still works.
      }
    }

    // Installe/actualise AUTOMATIQUEMENT le walled-garden de paiement sur ce
    // routeur (déjà en service comme neuf) : au plus une fois par process tant
    // que la liste d'hôtes ne change pas. Réutilise la connexion courante.
    try {
      await reconcileWalledGardenOnce(
        client,
        new URL(getAppUrl()).host,
        routerId,
        await getOrgWalledGardenDisabledHosts(router.orgId),
      );
    } catch {
      // Non-fatal — réessayé au prochain sync (routeur sans hotspot, hiccup API).
    }

    // Durcissement (hardening.ts) : MikHmon et ports d'administration fermés
    // au Wi-Fi des clients, mot de passe d'usine de MikHmon remplacé.
    try {
      await reconcileHardeningOnce(client, routerId);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: "warn",
          msg: "router hardening failed",
          routerId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }

    // Mise à jour auto de MikHmon : dépose l'habillage courant dans le conteneur
    // (refonte d'habillage), et — si activé — met l'image à jour (refonte
    // totale) en préservant la session. Ne jette jamais la synchro.
    try {
      await reconcileMikhmonAutoUpdate(client, routerId);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: "warn",
          msg: "mikhmon auto-update failed",
          routerId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }

    // Flux de paiement du portail : re-pousse login.html (bouton « Payer »
    // direct, sans code SMS) sur les portails déjà installés, UNE fois par
    // routeur, borné par process. Idempotent, repris si le routeur était absent.
    try {
      await reconcilePortalFlowOnce(routerId);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: "warn",
          msg: "portal flow self-heal failed",
          routerId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }

    // Réaligne AUTOMATIQUEMENT le login-by du profil hotspot actif sur
    // cookie,http-chap,http-pap (login par code + session cookie) — même logique
    // que le walled-garden : un routeur pas passé par l'auto-setup complet (ex.
    // MAMBA WIFI) obtient ainsi le réglage sans intervention, et le garde. Ne
    // réécrit le profil que si la valeur est incomplète (idempotent). Capture
    // aussi le host de login live (dns-name/hotspot-address) et le persiste si la
    // base ne l'a pas → active l'AUTO-CONNEXION du portail. Best-effort.
    try {
      const { loginHost } = await ensureHotspotLoginByCode(client);
      await persistRouterLoginHost(routerId, loginHost);
    } catch {
      // Non-fatal — réessayé au prochain sync (routeur sans hotspot, hiccup API).
    }

    // Suivi AUTOMATIQUE de la consommation : relève les compteurs WAN + zones,
    // met à jour l'accumulateur de conso, et applique/retire les brides de débit
    // selon les quotas. Réutilise la connexion courante. Best-effort : un
    // routeur sans quota configuré n'écrit qu'un accumulateur, sans rien brider.
    try {
      await updateRouterUsage(client, router);
    } catch {
      // Non-fatal — réessayé au prochain sync.
    }
  } catch (err) {
    if (markOfflineOnFailure) {
      if (await keepVpnRouterOnlineWhenHandshakeIsFresh(router)) {
        return {
          success: false,
          error:
            "Sync failed: l'API MikroTik est momentanément indisponible, mais le tunnel WireGuard est actif.",
        };
      }
      await db
        .update(routers)
        .set({ status: "offline", lastSyncAt: new Date() })
        .where(eq(routers.id, routerId));
      void notifyRouterWentOffline(routerId, router.status);
    }
    return {
      success: false,
      error: err instanceof Error ? `Sync failed: ${err.message}` : "Sync failed.",
    };
  } finally {
    client.close();
  }

  return { success: true };
}

/**
 * The Vercel Cron health check only runs once a day on the Hobby plan, so a
 * router whose WireGuard/OpenVPN handshake silently dies can sit shown as
 * "online" for up to 24h. As a cheap complement, pages that display router
 * status call this first: it re-syncs any router whose last successful sync
 * is older than `staleAfterMs`, so simply opening the dashboard self-corrects
 * a stale status instead of waiting for the cron.
 *
 * This must also include routers already marked "offline" — otherwise a
 * router whose tunnel recovers (or one that never had its first successful
 * sync) stays stuck showing offline forever, since nothing else re-checks it.
 */
/** Sondes menées en parallèle. MÊME plafond que le cron de santé, et pour la
 *  même raison : les sondes passent toutes par un relais à 1 vCPU, où une
 *  douzaine de poignées de main SSH simultanées se privent mutuellement de CPU
 *  et produisent des « Read timed out » qui marquent hors ligne des routeurs
 *  parfaitement sains. Sans plafond, élargir le rafraîchissement à TOUT le parc
 *  aurait créé exactement la panne qu'il corrige. */
const REFRESH_CONCURRENCY = 4;

/**
 * `orgId` à `null` = TOUT le parc, toutes organisations confondues.
 *
 * POURQUOI : la page /admin/router d'un superadmin affiche les routeurs de
 * toutes les organisations, mais ne rafraîchissait que la SIENNE. Les autres
 * restaient figés sur le dernier passage du cron quotidien — mesuré le
 * 2026-08-24 : HSPT-GALAXY et HSPT-SAKONG répondaient au ping, leur API 8728
 * était ouverte et leur poignée de main WireGuard datait d'une minute, mais
 * l'écran les donnait hors ligne depuis treize heures. L'inverse est aussi
 * vrai : un routeur tombé après le passage du cron restait affiché en ligne
 * jusqu'au lendemain.
 */
export async function refreshStaleRouters(
  orgId: string | null,
  staleAfterMs = 5 * 60 * 1000,
) {
  const db = getDb();
  const cutoff = new Date(Date.now() - staleAfterMs);

  const candidates = await db
    .select({ id: routers.id })
    .from(routers)
    .where(
      and(
        orgId === null ? undefined : eq(routers.orgId, orgId),
        inArray(routers.status, ["online", "installing", "offline"]),
        or(isNull(routers.lastSyncAt), lt(routers.lastSyncAt, cutoff)),
      ),
    );

  let curseur = 0;
  await Promise.all(
    Array.from({ length: Math.min(REFRESH_CONCURRENCY, candidates.length) }, async () => {
      while (curseur < candidates.length) {
        const r = candidates[curseur++];
        await syncRouterStats(r.id, { timeoutMs: 10000, markOfflineOnFailure: true });
      }
    }),
  );
}
