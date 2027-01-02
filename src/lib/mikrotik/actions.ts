"use server";

import { resumeReparationDates } from "./resume-reparation-dates";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { randomBytes, randomUUID } from "crypto";
import { and, eq, count, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers, organizations } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { denyRouterForSession, scopeRoutersClause } from "@/lib/org/member-sites";
import { getOrgDial } from "@/lib/portal/org-dial";
import { getAppUrl } from "@/lib/net/app-url";
import { RouterOSClient } from "./client";
import { encryptSecret } from "./crypto";
import { API_USERNAME, INSTALL_TOKEN_TTL_MS, hashToken } from "./install-token";
import { syncRouterStats, connectToRouter, refreshStaleRouters } from "./router-sync";
import { revokeVpnPeer, revokeOpenvpnPeer, revokeSstpPeer } from "./relay";
import { isTunnelMethod } from "./tunnel-methods";
import { shardForIndex } from "./shards";
import { optimizeWifiThroughput, fixWifiDfs } from "./wifi-compat";
import { lockRouterInterfaces, unlockRouterInterfaces } from "./router-lock";
import {
  optimizeRouterThroughput as optimizeThroughput,
  runRouterSpeedTest,
  setRouterBandwidthCap as setBandwidthCap,
} from "./router-throughput";
import { auditRouter } from "./router-audit";
import { isRightsRefusal } from "./router-update";
import { ensureMikhmonLocalAccess } from "./mikhmon-local-access";
import { isResetMode, resetCommand, resetModeSpec, type ResetMode } from "./routeros-reset";
import { describeApiPortVerdict, probeApiPortWith } from "./api-port-probe";
import { openRouterTunnel } from "./relay";
import {
  ensureApiGroupPolicy,
  apiGroupPolicyCommand,
  grantPolicies,
  REQUIRED_API_GROUP_POLICIES,
  rewriteIsoExpiryComments,
  repairExpirySweeps,
  repairOwnerSweep,
  repairSalesDisplay,
  unbindMacBoundTickets,
  upgradeRouterboardFirmware,
  superfluousServicesToDisable,
} from "./router-audit-fixes";
import { ensureApiReachableFromContainer } from "./api-service-access";
import {
  inspectPortalTls,
  portalTlsBroken,
  portalTlsRepairCommands,
} from "./portal-tls";
import { ensureWalledGarden, walledGardenHosts } from "./walled-garden";
import { resolveAppAddresses } from "@/lib/net/app-addresses";
import { getOrgWalledGardenDisabledHosts } from "./walled-garden-config";
import { resolveMikhmonContainerAddress } from "./mikhmon-tunnel-access";
import { createVpnInstall } from "./vpn-install";
import { migrateMikhmonToFlash } from "./mikhmon-flash";
import { expiredTickets, previewExpiredTickets, removeExpiredTickets } from "./expired-tickets";
import { grosFichiers, installerMenage } from "./menage";
import { writeMikhmonSession } from "./mikhmon-session";
import { repostMikhmonSession } from "./mikhmon-session-repost";
import { getOrCreateMikhmonAdminPassword } from "./mikhmon-admin-password";
import { decryptSecret } from "./crypto";
import { MIKHMON_DEFAULT_PASSWORD } from "./hardening";
import { isValidCoordinate } from "@/lib/geo/geocode";

/**
 * Relay shard for a newly-created router — round-robin over s1..s4 keyed on the
 * current router count, so the fleet stays evenly spread across shards. Stored
 * once at creation and never changed (see shards.ts / the relay-sharding spec).
 */
async function nextRelayShard(db: ReturnType<typeof getDb>): Promise<string> {
  const [row] = await db.select({ n: count() }).from(routers);
  return shardForIndex(Number(row?.n ?? 0));
}

/**
 * Lit la localisation posée par RouterLocationPicker.
 *
 * Le point n'est retenu que s'il est VALIDE : une latitude bricolée à la main
 * (« 5,34 » avec une virgule, un champ à moitié rempli, 0/0) ne doit pas
 * s'enregistrer en base et poser la zone au large du Ghana. Les lignes
 * d'adresse, elles, sont acceptées seules : connaître le quartier sans le
 * point reste utile pour envoyer quelqu'un sur place.
 */
function readLocation(formData: FormData) {
  const texte = (cle: string) => {
    const valeur = String(formData.get(cle) ?? "").trim();
    return valeur ? valeur.slice(0, 160) : null;
  };
  const latitude = Number(String(formData.get("latitude") ?? "").trim());
  const longitude = Number(String(formData.get("longitude") ?? "").trim());
  const situe = isValidCoordinate(latitude, longitude);

  return {
    latitude: situe ? latitude.toFixed(6) : null,
    longitude: situe ? longitude.toFixed(6) : null,
    locationStreet: texte("locationStreet"),
    locationNeighbourhood: texte("locationNeighbourhood"),
    locationCommune: texte("locationCommune"),
    locationCountry: texte("locationCountry"),
  };
}

export async function connectRouter(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  // Lier un MikroTik est GRATUIT (plus d'approbation superadmin). La
  // facturation est portée par l'auto-setup (15 000 XOF, payé en ligne) et par
  // les services d'accès distant (par onglet × durée), pas par le liage.

  const name = String(formData.get("name") ?? "").trim();
  const host = String(formData.get("host") ?? "").trim();
  const apiPort = Number(formData.get("apiPort") ?? 8728);
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!name || !host || !username) {
    return { error: "Name, host, and username are required." };
  }

  const client = new RouterOSClient();
  let model = "Unknown";

  try {
    await client.connect(host, apiPort, username, password);
    const [resource] = await client.talk(["/system/resource/print"]);
    model = resource?.["board-name"] ?? "Unknown";
    // Push the admin-chosen name to the router itself instead of adopting
    // whatever identity it already had (often just the factory default).
    await client.talk(["/system/identity/set", `=name=${name}`]);
  } catch (err) {
    client.close();
    return {
      error:
        err instanceof Error
          ? `Le routeur ne répond pas : ${err.message}`
          : "Le routeur ne répond pas.",
    };
  } finally {
    client.close();
  }

  const db = getDb();
  await db.insert(routers).values({
    orgId: session.orgId,
    name,
    model,
    host,
    apiPort,
    username,
    passwordEncrypted: encryptSecret(password),
    status: "online",
    lastSyncAt: new Date(),
    relayShard: await nextRelayShard(db),
    ...readLocation(formData),
  });

  revalidatePath("/admin/router");
  revalidatePath("/admin/settings/router-setup");
  return { success: true };
}

/**
 * Renseigne ou corrige la localisation d'un routeur DÉJÀ enregistré.
 *
 * Sans ce chemin, la localisation n'existait que pour les routeurs créés après
 * la fonctionnalité : tout le parc déjà en place restait sans adresse, à vie.
 * C'est aussi ici qu'on corrige un quartier deviné de travers par le
 * géocodage, ou qu'on suit un déménagement.
 *
 * Borné à l'organisation (le superadmin voit tout le parc) : un opérateur ne
 * doit pas pouvoir déplacer la zone d'un autre client.
 */
export async function updateRouterLocation(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  const routerId = String(formData.get("routerId") ?? "").trim();
  if (!routerId) return { error: "Routeur introuvable." };

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, orgId: routers.orgId, siteId: routers.siteId })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  await db.update(routers).set(readLocation(formData)).where(eq(routers.id, routerId));

  revalidatePath("/admin/router");
  revalidatePath(`/admin/router/${routerId}`);
  return { success: true } as const;
}

export async function refreshRouterStats(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);

  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Router not found." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Router is missing connection details." };
  }

  const result = await syncRouterStats(routerId);
  if (!result.success) return { error: result.error };

  revalidatePath("/admin/router");
  return { success: true };
}

/** Rafraîchit les routeurs visibles dont la dernière synchro a plus de 25 s. */
export async function refreshFleetStats() {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };
  // ponytail: une passe par écran ouvert ; le seuil de 25 s dédoublonne les onglets.
  await refreshStaleRouters(isSuperAdmin(session.role) ? null : session.orgId, 25_000);
  return { success: true };
}

/**
 * OPTIMISE LE DÉBIT WiFi d'un routeur (bouton « Optimiser le WiFi » de la fiche
 * routeur) — le correctif « faible connexion » en un clic : unifie le SSID sur
 * les deux bandes (band steering → les appareils prennent la 5GHz rapide), met
 * la 5GHz en 80MHz et la 2.4GHz en 20MHz. Conserve le SSID existant. Ne touche
 * ni au hotspot ni aux forfaits.
 */
export async function optimizeRouterWifi(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour optimiser le WiFi.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await optimizeWifiThroughput(client);
    if (res.applied.length === 0) {
      // Pas de radio / pas de SSID / échec total : renvoyer un message clair.
      return res.failed.length > 0
        ? { error: `Optimisation refusée par le routeur : ${res.failed[0].error}` }
        : { error: res.note ?? res.summary };
    }
    revalidatePath("/admin/router");
    revalidatePath(`/admin/router/${routerId}`);
    revalidatePath("/admin/users");
    return { success: true, summary: res.summary };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec de l'optimisation : ${err.message}` : "Échec de l'optimisation.",
    };
  } finally {
    client.close();
  }
}

/**
 * Correctif injectable « radio 5 GHz coincée en DFS » : pose un pays réglementaire
 * (si manquant) et force un canal NON-DFS (skip-dfs) sur chaque radio 5 GHz, pour
 * qu'elle sorte du « channel availability check » perpétuel et diffuse enfin.
 * Voir fixWifiDfs (validé sur RB4011 / RouterOS 7.23).
 */
export async function fixRouterWifiDfs(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour corriger le WiFi.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await fixWifiDfs(client);
    if (res.applied.length === 0) {
      return res.failed.length > 0
        ? { error: `Correctif refusé par le routeur : ${res.failed[0].error}` }
        : { error: res.note ?? "Aucune radio 5 GHz à corriger." };
    }
    revalidatePath("/admin/router");
    revalidatePath(`/admin/router/${routerId}`);
    revalidatePath("/admin/users");
    const failedNote = res.failed.length > 0 ? ` (${res.failed.length} échec(s))` : "";
    return {
      success: true,
      summary: `Canal WiFi corrigé (non-DFS) sur : ${res.applied.join(", ")}${failedNote}. Comptez ~1 min de reprise.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec du correctif WiFi : ${err.message}` : "Échec du correctif WiFi.",
    };
  } finally {
    client.close();
  }
}

/**
 * Correctif d'audit « firmware RouterBOARD périmé » : stage le firmware du
 * bootloader embarqué par le RouterOS courant (/system/routerboard/upgrade).
 * NE redémarre PAS — le firmware s'applique au prochain reboot (à planifier
 * hors-pointe). Idempotent : no-op si déjà à jour ou si ce n'est pas un
 * RouterBOARD.
 */
export async function upgradeRouterFirmware(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour mettre à niveau le firmware.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await upgradeRouterboardFirmware(client);
    if (!res.applied) {
      return {
        success: true,
        summary: res.routerboard
          ? `Firmware RouterBOARD déjà à jour (${res.current}).`
          : "Pas de RouterBOARD à mettre à niveau (firmware géré autrement).",
      };
    }
    revalidatePath(`/admin/router/${routerId}`);
    return {
      success: true,
      needsReboot: true as const,
      summary: `Firmware RouterBOARD ${res.current} → ${res.target} prêt. Un redémarrage l'applique : le Wi-Fi est coupé 2 à 5 minutes. Lancez-le maintenant, ou plus tard aux heures creuses.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec de la mise à niveau firmware : ${err.message}` : "Échec de la mise à niveau firmware.",
    };
  } finally {
    client.close();
  }
}

/**
 * Correctif d'audit « MikHmon : tickets sans expiration & revenu absent » :
 * complète les permissions API du groupe de service (safelinkhub-group) —
 * notamment « policy », sans laquelle le MikHmon hébergé ne peut poser ni les
 * schedulers d'expiration ni le journal de revenu. Idempotent, sans coupure
 * (n'affecte que le compte de service).
 */
/**
 * Rend l'API du routeur joignable depuis le conteneur MikHmon.
 *
 * C'est le correctif de « MikroTik Not Connected » : la liste `address=` du
 * service API a perdu le réseau du conteneur, RouterOS refuse sa connexion, et
 * l'interface de tickets reste vide alors que tout le reste fonctionne. On
 * AJOUTE l'adresse réelle du conteneur (lue sur l'appareil — un MikHmon posé à
 * la main vit sur une autre veth) sans jamais retirer d'entrée : celle du
 * tunnel porte la connexion qui applique le correctif.
 */
export async function fixRouterMikhmonApiAccess(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour corriger l'accès API.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const containerIp = await resolveMikhmonContainerAddress(client);
    const res = await ensureApiReachableFromContainer(client, containerIp);
    if (!res.found) {
      return { error: "Service API introuvable dans /ip/service — routeur non standard." };
    }
    if (!res.applied) {
      return {
        success: true,
        summary: `L'API acceptait déjà le conteneur MikHmon (${containerIp}). Si l'interface de tickets reste vide, le blocage est ailleurs : identifiants du compte de service, ou conteneur arrêté.`,
      };
    }
    revalidatePath(`/admin/router/${routerId}`);
    const morceaux = [
      res.added ? `${res.added} ajouté à la liste des sources autorisées` : null,
      res.wasDisabled ? "service API rallumé" : null,
    ].filter(Boolean);
    return {
      success: true,
      summary: `Accès API réparé (${morceaux.join(", ")}) : « ${res.before || "aucune restriction"} » → « ${res.after} ». Rechargez MikHmon — la session doit passer de « Not Connected » à connectée, et les tickets réapparaître.`,
    };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Échec de la réparation de l'accès API : ${err.message}`
          : "Échec de la réparation de l'accès API.",
    };
  } finally {
    client.close();
  }
}

/**
 * Complète les droits API du compte de service.
 *
 * `admin` est le compte du ROUTEUR, saisi à l'écran et employé le temps d'une
 * commande. Il faut bien celui-là : « policy » est la permission qui gouverne
 * les permissions, et le compte de service — avec lequel l'application se
 * connecte d'ordinaire — ne peut pas se l'accorder à lui-même (RouterOS :
 * « not enough permissions »). Ces identifiants ne sont NI enregistrés, NI
 * journalisés : ils vivent le temps de la connexion, comme dans l'assistant de
 * liaison qui les demande déjà pour poser un routeur.
 */
export async function fixRouterApiGroupPolicy(
  routerId: string,
  admin?: { username: string; password: string },
) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  /* Même chemin de connexion (tunnel VPN compris) : seules les informations
     d'identification changent, et seulement en mémoire. */
  const cible =
    admin && admin.username.trim()
      ? {
          ...router,
          username: admin.username.trim(),
          passwordEncrypted: encryptSecret(admin.password),
        }
      : router;

  let client: RouterOSClient;
  try {
    client = await connectToRouter(cible);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Connexion refusée : ${err.message}.${admin ? " Vérifiez l'identifiant et le mot de passe du compte administrateur." : " Le routeur doit être en ligne."}`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await ensureApiGroupPolicy(client);
    if (!res.found) {
      return { error: "Groupe de service « safelinkhub-group » introuvable — relancez l'installation VPN du routeur." };
    }
    if (res.refused) {
      return {
        needsAdmin: true as const,
        error: admin
          ? `Ce compte n'a pas le droit de modifier les permissions. Prenez celui du groupe « full », ou passez la commande sur place : ${apiGroupPolicyCommand()}`
          : `Le compte de service ne peut pas s'accorder « ${res.missing.join(", ")} » lui-même. Donnez le compte administrateur du routeur :`,
      };
    }
    if (!res.applied) {
      return { success: true, summary: "Droits API déjà complets." };
    }
    /* La tâche des revenus garde les droits d'AVANT : on la remet en état, par
       une connexion NEUVE du compte de service (les droits d'une session sont
       figés à son ouverture). Les droits sont déjà rendus : un échec ici ne
       doit pas faire croire le contraire. */
    const service = await connectToRouter(router).catch(() => null);
    if (service) {
      try {
        await repairOwnerSweep(service);
      } finally {
        service.close();
      }
    }
    revalidatePath(`/admin/router/${routerId}`);
    return {
      success: true,
      summary: `Droits API complétés (ajout de ${res.missing.map((m) => `« ${m} »`).join(", ")}). Le MikHmon hébergé peut désormais faire expirer les tickets et afficher le revenu sur ce routeur.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec de la correction des droits API : ${err.message}` : "Échec de la correction des droits API.",
    };
  } finally {
    client.close();
  }
}

/**
 * Délie les tickets épinglés à une adresse MAC, sur UN routeur.
 *
 * Le bug : la livraison du portail créait chaque compte hotspot avec le MAC vu
 * à l'achat, pour empêcher le partage du code. Les téléphones changent de MAC
 * privée régulièrement — le client revient quelques heures après avec une autre
 * adresse et son code est refusé. Corrigé à la source dans fulfill.ts ; cette
 * action répare les tickets DÉJÀ vendus.
 *
 * Les comptes de roaming (nom = MAC) sont épargnés : les délier casserait
 * l'auto-connexion inter-zones.
 */
export async function fixRouterMacBoundTickets(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour délier les tickets.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await unbindMacBoundTickets(client);
    revalidatePath(`/admin/router/${routerId}`);
    if (res.found === 0) {
      return {
        success: true,
        summary: `Aucun ticket épinglé sur ${router.name}.${res.skippedRoaming > 0 ? ` (${res.skippedRoaming} compte(s) de roaming épargné(s).)` : ""}`,
      };
    }
    return {
      success: true,
      summary: `${res.unbound}/${res.found} ticket(s) déliés sur ${router.name} — ils refonctionnent quel que soit l'appareil.${res.skippedRoaming > 0 ? ` ${res.skippedRoaming} compte(s) de roaming épargné(s).` : ""}`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec : ${err.message}` : "Échec du déliage des tickets.",
    };
  } finally {
    client.close();
  }
}

/**
 * Même correction, sur TOUT LE PARC de l'organisation (tous les routeurs pour
 * un superadmin). Chaque routeur est traité indépendamment : un routeur hors
 * ligne est signalé nommément et n'interrompt pas les autres.
 *
 * Idempotent — relancer après le retour d'un routeur ne retouche que lui.
 */
export async function fixAllRoutersMacBoundTickets(): Promise<
  | { error: string }
  | {
      success: true;
      routersScanned: number;
      found: number;
      unbound: number;
      skippedRoaming: number;
      repaired: string[];
      unreachable: string[];
    }
> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const fleet = await db
    .select()
    .from(routers)
    .where(
      isSuperAdmin(session.role) ? isNotNull(routers.id) : and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)),
    );
  if (fleet.length === 0) return { error: "Aucun routeur enregistré." };

  let unbound = 0;
  let found = 0;
  let skippedRoaming = 0;
  const repaired: string[] = [];
  const unreachable: string[] = [];

  for (const router of fleet) {
    let client: RouterOSClient;
    try {
      client = await connectToRouter(router);
    } catch {
      unreachable.push(router.name);
      continue;
    }
    try {
      const res = await unbindMacBoundTickets(client);
      found += res.found;
      unbound += res.unbound;
      skippedRoaming += res.skippedRoaming;
      if (res.unbound > 0) repaired.push(`${router.name} (${res.unbound})`);
    } catch {
      unreachable.push(router.name);
    } finally {
      client.close();
    }
  }

  revalidatePath("/admin/router");
  return {
    success: true as const,
    routersScanned: fleet.length - unreachable.length,
    found,
    unbound,
    skippedRoaming,
    repaired,
    unreachable,
  };
}

/**
 * Répare les dates d'expiration d'UN routeur, en une seule connexion :
 * balayage, dates des tickets, ventes. Rien n'est supprimé, et une date déjà au
 * bon format n'est pas retouchée : on peut relancer.
 *
 * Remplace le passage sur tout le parc, qui s'arrêtait avant la fin faute de
 * temps et annonçait des dizaines de routeurs non traités.
 */
export async function repairRouterTicketDates(
  routerId: string,
): Promise<{ error: string } | { success: true; summary: string }> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch {
    return { error: "Routeur injoignable. Réessayez quand il sera en ligne." };
  }
  try {
    /* Le balayage D'ABORD : réécrire des dates que personne ne lit ne
       supprimerait toujours rien. */
    const sweep = await repairExpirySweeps(client);
    const dates = await rewriteIsoExpiryComments(client);
    const ventes = await repairSalesDisplay(client);
    revalidatePath(`/admin/router/${routerId}`);
    return { success: true as const, summary: resumeReparationDates({
      dates: dates.rewritten,
      echecs: dates.failed,
      reconstruites: dates.corrupted,
      balayages: sweep.repaired,
      connexions: sweep.onLoginRepaired,
      ventes: ventes.rewritten,
    }) };
  } catch {
    return { error: "Le routeur a cessé de répondre pendant la réparation. Relancez : ce qui est déjà réparé le reste." };
  } finally {
    client.close();
  }
}

/**
 * Remet en service le balayage d'expiration d'un routeur.
 *
 * C'est le correctif de FOND : tant que le balayage calcule un « aujourd'hui »
 * illisible, aucun ticket ne s'éteint, quel que soit le format des
 * commentaires. À appliquer avant — ou avec — la réécriture des dates.
 */
/**
 * Éteint les services qui écoutent pour rien sur le routeur.
 *
 * Constaté sur HS-DIARA-RB4011 : serveur PPTP et testeur de débit ouverts sur
 * un routeur qui rejoint SafeLinkHub par WireGuard. Ce correctif ne touche
 * QUE la liste SUPERFLUOUS_SERVICES — jamais l'API, WinBox, FTP, la console
 * web ni SSH, dont SafeLinkHub, les sauvegardes ou un dépannage dépendent.
 */
/**
 * Repasse le portail captif en HTTP (correctif « portal-tls » du diagnostic).
 *
 * Le mini-navigateur des téléphones refuse le certificat auto-signé d'un
 * routeur : il affiche « le réseau présente des problèmes de sécurité » à la
 * place de la page de connexion, et le client ne peut plus acheter. On retire
 * donc le certificat du profil hotspot, `https` de `login-by`, et on éteint
 * `www-ssl` qui répondait en 443 à toute requête d'un client pas encore
 * authentifié. Rien d'autre n'est touché : l'API, WinBox, SSH et la console web
 * en clair restent tels quels — c'est par là qu'on dépanne.
 */
export async function fixRouterPortalTls(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour ce correctif.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const [servers, profiles, services] = await Promise.all([
      client.talk(["/ip/hotspot/print"]).catch(() => []),
      client.talk(["/ip/hotspot/profile/print"]).catch(() => []),
      client.talk(["/ip/service/print", "=.proplist=.id,name,disabled,port"]).catch(() => []),
    ]);
    const state = inspectPortalTls(
      servers as Record<string, string>[],
      profiles as Record<string, string>[],
      services as Record<string, string>[],
    );
    if (!portalTlsBroken(state)) {
      return { success: true, summary: "Le portail est déjà servi en clair — rien à corriger." };
    }

    for (const cmd of portalTlsRepairCommands(state)) {
      await client.talk(cmd);
    }

    const faits: string[] = [];
    if (state.profiles.length > 0) {
      faits.push(
        `page de connexion remise en HTTP sur ${state.profiles.map((p) => `« ${p.name} »`).join(", ")}`,
      );
    }
    if (state.wwwSsl) faits.push("service www-ssl éteint");
    return {
      success: true,
      summary: `Portail réparé : ${faits.join(" ; ")}. Reconnectez un téléphone au WiFi pour vérifier.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Correctif refusé : ${err.message}` : "Correctif refusé.",
    };
  } finally {
    client.close();
  }
}

/**
 * Réinstalle le walled-garden du routeur (correctif « walled-garden »).
 *
 * Un client pas encore authentifié ne peut joindre QUE cette liste. Si
 * safelinkhub.io n'y figure pas, le portail affiche « Connexion à
 * safelinkhub.io impossible depuis ce WiFi » et personne ne peut acheter —
 * peu importe l'état du SMS ou de la passerelle de paiement. La liste est
 * pourtant réinstallée à chaque synchronisation : ce bouton sert aux routeurs
 * qui n'en font plus (longtemps hors contact, restaurés d'une sauvegarde, ou
 * porteurs d'entrées écrites par un serveur de développement).
 */
export async function fixRouterWalledGarden(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour ce correctif.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const appHost = new URL(getAppUrl()).host;
    const desactives = await getOrgWalledGardenDisabledHosts(router.orgId).catch(() => []);
    const { added, removed, failed, pinned } = await ensureWalledGarden(client, appHost, desactives);
    if (added.length === 0) {
      const raison = failed[0]?.reason ?? "aucune raison renvoyée";
      return { error: `Aucune entrée n'a pu être posée — le routeur a répondu : ${raison}` };
    }
    /* Un refus partiel se DIT, avec la raison du routeur. C'est ce silence qui
       a laissé un walled-garden incomplet survivre à des dizaines de
       réinstallations : le correctif annonçait un succès, le diagnostic
       reportait un manque, et rien ne reliait les deux. */
    const reste =
      failed.length > 0
        ? ` ${failed.length} refusée(s) par le routeur : ${failed
            .slice(0, 3)
            .map((f) => `${f.host} (${f.reason})`)
            .join(" ; ")}${failed.length > 3 ? "…" : ""}`
        : "";
    /* L'ancrage est la partie qui décide vraiment : on le nomme, adresses
       comprises, pour qu'une capture d'écran suffise à savoir ce qui a été
       posé — et pour qu'une résolution vide se voie au lieu de passer pour un
       succès. */
    const ancrage =
      pinned.length > 0
        ? ` ${appHost} est ancré sur ${pinned.join(" et ")} (DNS du routeur + autorisation par adresse).`
        : ` ATTENTION : aucune adresse n'a pu être résolue pour ${appHost}, l'ancrage n'a pas été posé.`;
    return {
      success: true,
      summary: `Walled-garden à jour : ${added.length} hôte(s) joignables avant connexion${removed > 0 ? `, ${removed} entrée(s) en trop retirée(s)` : ""}.${ancrage}${reste} Reprenez un achat depuis le portail pour vérifier.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Correctif refusé : ${err.message}` : "Correctif refusé.",
    };
  } finally {
    client.close();
  }
}

export async function cleanupRouterServices(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour ce ménage.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const services = (await client
      .talk(["/ip/service/print", "=.proplist=.id,name,disabled"])
      .catch(() => [])) as Record<string, string>[];
    const pptp = (await client.talk(["/interface/pptp-server/server/print"]).catch(() => [])) as Record<string, string>[];
    const btest = (await client.talk(["/tool/bandwidth-server/print"]).catch(() => [])) as Record<string, string>[];

    const aCouper = superfluousServicesToDisable({
      telnet: services.find((r) => r.name === "telnet") ? services.find((r) => r.name === "telnet")!.disabled !== "true" : undefined,
      pptp: pptp.length ? pptp[0].enabled === "true" || pptp[0].disabled === "false" : undefined,
      "bandwidth-test": btest.length ? btest[0].enabled === "true" : undefined,
    });
    if (aCouper.length === 0) {
      return { success: true, summary: "Aucun service superflu ne tourne — rien à éteindre." };
    }

    const faits: string[] = [];
    for (const s of aCouper) {
      if (s.id === "telnet") {
        const row = services.find((r) => r.name === "telnet");
        if (!row) continue;
        await client.talk(["/ip/service/set", `=numbers=${row[".id"]}`, "=disabled=yes"]);
      } else if (s.id === "pptp") {
        await client.talk(["/interface/pptp-server/server/set", "=enabled=no"]);
      } else {
        await client.talk(["/tool/bandwidth-server/set", "=enabled=no"]);
      }
      faits.push(s.label);
    }

    revalidatePath(`/admin/router/${routerId}`);
    return { success: true, summary: `Éteint : ${faits.join(", ")}. L'API, WinBox, FTP, la console web et SSH sont intacts.` };
  } finally {
    client.close();
  }
}

export async function fixRouterExpirySweep(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour réparer le balayage.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await repairExpirySweeps(client);
    /* Même racine ISO : les ventes/revenus illisibles dans les rapports. On
       répare l'AFFICHAGE dans le même geste que l'expiration. */
    const disp = await repairSalesDisplay(client);
    if (
      res.stale === 0 &&
      res.onLoginRepaired === 0 &&
      disp.rewritten === 0 &&
      disp.ownerSweep !== "added" &&
      disp.ownerSweep !== "repaired"
    ) {
      return { success: true, summary: `Les ${res.total} balayage(s) savent déjà lire l'horloge et les ventes sont lisibles — rien à corriger.` };
    }
    revalidatePath(`/admin/router/${routerId}`);
    return {
      success: true,
      summary:
        `${res.repaired} balayage(s) remis en service` +
        (res.profiles.length > 0 ? ` (${res.profiles.join(", ")})` : "") +
        (res.onLoginRepaired > 0
          ? `, ${res.onLoginRepaired} script(s) de connexion complété(s) — les prochains tickets seront datés lisiblement`
          : "") +
        (disp.rewritten > 0
          ? `, ${disp.rewritten} vente(s) réécrite(s) — les revenus réapparaissent dans les rapports`
          : "") +
        (disp.ownerSweep === "added"
          ? `, planificateur de revenus posé (RouterOS 7.24+)`
          : disp.ownerSweep === "repaired"
            ? `, planificateur de revenus remis en état : les ventes retrouvent leur mois sous 2 min`
            : "") +
        (res.failed > 0 ? `, ${res.failed} en échec` : "") +
        `. Les tickets périmés partiront au prochain passage (~2 min 30).`,
    };
  } finally {
    client.close();
  }
}

/**
 * Réécrit au format MikHmon les dates d'expiration rendues en ISO.
 *
 * Ne supprime AUCUN ticket : rend seulement les dates lisibles par le balayage
 * déjà installé sur le routeur, qui retirera les périmés à son passage suivant
 * (toutes les ~2 min 30). Laisser le routeur décider évite qu'un correctif du
 * SaaS et les règles du profil se contredisent.
 */
export async function fixRouterTicketExpiryFormat(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour corriger les dates.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await rewriteIsoExpiryComments(client);
    if (res.found === 0 && res.corrupted === 0) {
      return { success: true, summary: "Aucune date au mauvais format — rien à corriger." };
    }
    revalidatePath(`/admin/router/${routerId}`);
    return {
      success: true,
      summary:
        `${res.rewritten} date(s) d'expiration réécrites au format MikHmon` +
        (res.corrupted > 0
          ? ` (dont ${res.corrupted} illisible(s), reconstruite(s) sur la durée du forfait — la vraie échéance était perdue)`
          : "") +
        (res.failed > 0 ? `, ${res.failed} en échec` : "") +
        `. Le balayage du routeur retirera les tickets périmés à son prochain passage (~2 min 30).`,
    };
  } finally {
    client.close();
  }
}

/** La liste de ce que purgeRouterExpiredTickets supprimerait. Lecture seule. */
export async function listRouterExpiredTickets(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  const client = await connectToRouter(router).catch(() => null);
  if (!client) return { error: "Routeur injoignable : il doit être en ligne pour lire ses tickets." };
  try {
    return (await previewExpiredTickets(client)) ?? { error: "L'horloge du routeur est fausse : la liste ne serait pas fiable. Remettez-le à l'heure, puis recommencez." };
  } catch {
    return { error: "Le routeur n'a pas rendu la liste. Réessayez." };
  } finally {
    client.close();
  }
}

/**
 * Supprime les tickets dont la date est passée (voir expired-tickets.ts). La
 * date est relue sur le routeur au moment du clic : ce que l'agent a compté
 * une minute plus tôt ne fait pas foi.
 */
export async function purgeRouterExpiredTickets(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  const client = await connectToRouter(router).catch(() => null);
  if (!client) return { error: "Routeur injoignable : il doit être en ligne pour supprimer ses tickets." };
  try {
    const res = await removeExpiredTickets(client);
    if (!res) return { error: "L'horloge du routeur est fausse : rien n'a été supprimé, des tickets valides auraient pu partir. Remettez-le à l'heure, puis recommencez." };
    revalidatePath(`/admin/router/${routerId}`);
    if (res.found === 0) return { success: true, summary: "Aucun ticket expiré sur ce routeur : rien à supprimer." };
    return {
      success: true,
      summary:
        `${res.removed} ticket(s) expiré(s) supprimé(s)` +
        (res.removed < res.found ? `, ${res.found - res.removed} refusé(s) par le routeur` : "") +
        `. Mémoire libre : ${res.freeBefore} Mo avant, ${res.freeAfter} Mo après.`,
    };
  } catch (err) {
    return { error: err instanceof Error ? `Suppression interrompue : ${err.message}` : "Suppression interrompue." };
  } finally {
    client.close();
  }
}

/** Pose sur le routeur le ménage de nuit (menage.ts) et le lance une première fois. */
export async function installRouterMenage(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  const client = await connectToRouter(router).catch(() => null);
  if (!client) return { error: "Routeur injoignable : il doit être en ligne pour recevoir le ménage de nuit." };
  try {
    // Une horloge en avance ferait partir des tickets encore valides.
    const [horloge] = await client.talk(["/system/clock/print", "=.proplist=date,time"], 20_000);
    if (!expiredTickets([], horloge)) return { error: "L'horloge du routeur est fausse : ménage non installé, des tickets valides auraient pu partir. Remettez-le à l'heure, puis recommencez." };
    const rapport = await installerMenage(client);
    const gros = grosFichiers(await client.talk(["/file/print", "=.proplist=name,size"], 20_000).catch(() => []));
    revalidatePath(`/admin/router/${routerId}`);
    return {
      success: true,
      summary:
        "Ménage installé, chaque nuit à 4 h 40. " +
        (rapport ? `Premier passage : ${rapport}.` : "Premier passage lancé ; son compte rendu sera dans le journal du routeur.") +
        (gros.length > 0 ? ` Plus gros fichiers du stockage : ${gros.join(", ")}.` : ""),
    };
  } catch (err) {
    return { error: err instanceof Error ? `Ménage non installé : ${err.message}` : "Ménage non installé." };
  } finally {
    client.close();
  }
}

/**
 * Redémarre le routeur, seul geste qui vide vraiment sa mémoire vive.
 *
 * Le compte de service n'a pas toujours le droit « reboot » (« not enough
 * permissions (9) ») : il se l'accorde, puis recommence sur une connexion
 * neuve. S'il ne le peut pas, `admin` — le compte du routeur, saisi une fois,
 * jamais enregistré — le lui donne pour de bon.
 */
export async function rebootRouterNow(
  routerId: string,
  admin?: { username: string; password: string },
): Promise<{ error?: string; summary?: string; success?: true; needsAdmin?: true }> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  /** null = parti : accepté, le routeur coupe la liaison sans répondre ; un refus arrive tout de suite. */
  const tenter = async (): Promise<{ error: string; droits?: true } | null> => {
    const client = await connectToRouter(router).catch(() => null);
    if (!client) return { error: "Routeur injoignable : il doit être en ligne pour redémarrer." };
    try {
      const containers = await client.talk(["/container/print", "=.proplist=root-dir"], 20_000).catch(() => []);
      if (containers.some((c) => /^\/?tmp\//.test(c["root-dir"] ?? ""))) {
        return { error: "MikHmon est installé en mémoire vive : un redémarrage l'effacerait. Appliquez d'abord « Déplacer sur la flash »." };
      }
      const refusal = await client.talk(["/system/reboot"], 8_000).then(
        () => null,
        (err: unknown) => (err instanceof Error && /permission|policy|not allowed|failure/i.test(err.message) ? err : null),
      );
      if (!refusal) return null;
      return { error: `Redémarrage refusé par le routeur (${refusal.message}). Lancez-le depuis WinBox : System, Reboot.`, ...(isRightsRefusal(refusal) ? { droits: true as const } : {}) };
    } finally {
      client.close();
    }
  };

  let echec = await tenter();
  if (echec?.droits) {
    const donneur = admin?.username.trim()
      ? { ...router, username: admin.username.trim(), passwordEncrypted: encryptSecret(admin.password) }
      : router;
    const client = await connectToRouter(donneur).catch(() => null);
    if (!client) {
      return admin
        ? { needsAdmin: true, error: "Connexion refusée. Vérifiez l'identifiant et le mot de passe du compte administrateur du routeur." }
        : { error: "Routeur injoignable : il doit être en ligne pour redémarrer." };
    }
    try {
      const droits = await grantPolicies(client, router.username ?? "", admin ? [...REQUIRED_API_GROUP_POLICIES, "reboot"] : ["reboot"]);
      if (droits === "refuse") {
        return {
          needsAdmin: true,
          error: admin
            ? "Ce compte n'a pas le droit de modifier les permissions. Prenez celui du groupe « full »."
            : "Il manque au compte SafeLinkHub le droit de redémarrer ce routeur. Tapez le compte administrateur du routeur, une seule fois : ce droit sera gardé.",
        };
      }
    } catch (err) {
      return { error: `Droit de redémarrer non accordé${err instanceof Error ? ` : ${err.message}` : ""}.` };
    } finally {
      client.close();
    }
    echec = await tenter();
  }
  if (echec) return { error: echec.error };
  return { success: true, summary: "Redémarrage lancé. Le Wi-Fi revient dans 2 à 5 minutes." };
}

/**
 * VERROUILLE le routeur (« kill-switch ») : coupe tous les ports d'accès + le
 * WiFi sauf ether1. Sert à paralyser un routeur à distance (ex. client qui n'a
 * pas payé) tout en gardant le tunnel de gestion vivant pour le déverrouiller.
 * Mémorise les interfaces coupées pour un déverrouillage exact.
 */
export async function lockRouterPorts(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Non authentifié." };
  // Réservé au superadmin (plateforme) : c'est un levier de recouvrement contre
  // un client non solvable, jamais une action en libre-service de l'org.
  if (!isSuperAdmin(session.role)) return { error: "Action réservée au superadmin." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router) return { error: "Routeur introuvable." };
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour être verrouillé.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await lockRouterInterfaces(client);
    await db
      .update(routers)
      .set({ portsLockedAt: new Date(), lockedInterfaces: res.locked })
      .where(eq(routers.id, routerId));
    revalidatePath("/admin/router");
    revalidatePath(`/admin/router/${routerId}`);
    revalidatePath("/admin/users");
    const n = res.locked.length + res.alreadyDisabled.length;
    return {
      success: true,
      summary: `Routeur verrouillé — ${n} interface(s) coupée(s), seul le WAN (${res.kept.join(", ")}) reste actif.`,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Échec du verrouillage.",
    };
  } finally {
    client.close();
  }
}

/** DÉVERROUILLE le routeur : réactive les interfaces coupées par lockRouterPorts. */
export async function unlockRouterPorts(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Non authentifié." };
  if (!isSuperAdmin(session.role)) return { error: "Action réservée au superadmin." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router) return { error: "Routeur introuvable." };
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour être déverrouillé.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await unlockRouterInterfaces(client, router.lockedInterfaces ?? null);
    await db
      .update(routers)
      .set({ portsLockedAt: null, lockedInterfaces: null })
      .where(eq(routers.id, routerId));
    revalidatePath("/admin/router");
    revalidatePath(`/admin/router/${routerId}`);
    revalidatePath("/admin/users");
    if (res.failed.length > 0) {
      return {
        success: true,
        summary: `Routeur déverrouillé — ${res.enabled.length} interface(s) réactivée(s), ${res.failed.length} en échec (${res.failed[0].name} : ${res.failed[0].error}).`,
      };
    }
    return { success: true, summary: `Routeur déverrouillé — ${res.enabled.length} interface(s) réactivée(s).` };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec du déverrouillage : ${err.message}` : "Échec du déverrouillage.",
    };
  } finally {
    client.close();
  }
}

/**
 * OPTIMISE LE DÉBIT routé (bouton « Optimiser le débit ») : fasttrack des
 * connexions établies + désactivation des règles layer7 (tueur de débit).
 * Garde le filtrage tls-host/ports intact. Idempotent.
 */
export async function optimizeRouterThroughput(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour optimiser le débit.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await optimizeThroughput(client);
    revalidatePath(`/admin/router/${routerId}`);
    return { success: true, summary: res.summary };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec de l'optimisation débit : ${err.message}` : "Échec de l'optimisation débit.",
    };
  } finally {
    client.close();
  }
}

/**
 * CORRECTIF « MikHmon en RAM » : déplace le conteneur MikHmon du tmpfs vers la
 * flash NAND (persistant). Long (re-pull de l'image) → lancé en ARRIÈRE-PLAN
 * (after) pour éviter la coupure Cloudflare ~100 s ; l'utilisateur ré-analyse
 * ensuite pour confirmer.
 */
/**
 * Redirige l'accès distant MikHmon vers le conteneur RÉELLEMENT présent.
 *
 * Rejoue ensureMikhmonTunnelAccess, qui lit désormais l'adresse du conteneur
 * sur l'appareil au lieu de supposer celle de la veth SafeLinkHub, et redresse
 * une règle existante mal dirigée. Idempotent, et synchrone : l'opérateur doit
 * savoir tout de suite si c'était bien ça.
 */
/**
 * Démarre le conteneur MikHmon arrêté.
 *
 * Un conteneur arrêté est la cause la plus directe d'un accès distant qui
 * expire : le réseau a beau être parfaitement configuré, rien n'écoute au bout.
 * Cette ligne d'audit n'avait pourtant aucun bouton — il fallait ouvrir WinBox.
 *
 * Synchrone et borné : on démarre, puis on vérifie réellement que le conteneur
 * est passé en marche, au lieu d'annoncer un succès sur la seule absence
 * d'erreur. RouterOS accepte /container/start sans broncher même quand le
 * démarrage échouera ensuite (image absente, veth arrachée).
 */
/**
 * Réinstalle le conteneur MikHmon : arrêt, suppression, recréation, démarrage.
 *
 * L'escalade au-dessus de « Démarrer MikHmon », pour un conteneur que le
 * démarrage ne récupère plus (image corrompue, veth arrachée). Le conteneur
 * est recréé AU MÊME EMPLACEMENT — une installation sur clé USB y reste, la
 * remettre sur la flash interne casserait les boards dont elle est trop petite.
 *
 * En arrière-plan : le re-téléchargement de l'image prend 1 à 3 minutes, bien
 * au-delà de ce qu'une action HTTP peut tenir.
 */
export async function startMikhmonContainer(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 20000);
  } catch (err) {
    return { error: err instanceof Error ? `Routeur injoignable : ${err.message}` : "Routeur injoignable." };
  }

  // RouterOS ≤7.22 rapporte « status », 7.23+ le booléen « running ».
  const readStatus = (row: Record<string, string> | undefined) =>
    String(
      row?.status ?? (row?.running === "true" ? "running" : row?.running === "false" ? "stopped" : ""),
    ).toLowerCase();

  try {
    const rows = await client.talk(["/container/print"]);
    const container = rows.find(
      (row) =>
        /mikhmon/i.test(String(row.name ?? "")) ||
        /mikhmon/i.test(String(row["root-dir"] ?? "")) ||
        /mikhmon/i.test(String(row.tag ?? "")),
    );
    if (!container?.[".id"]) {
      return {
        error:
          "Aucun conteneur MikHmon sur ce routeur. Lancez l'auto-setup pour l'installer.",
      };
    }
    if (readStatus(container) === "running") {
      return { success: true, summary: "Le conteneur MikHmon tourne déjà." };
    }

    await client.talk(["/container/start", `=numbers=${container[".id"]}`]);

    // Vérification réelle : jusqu'à ~15 s, le temps que RouterOS bascule l'état.
    let status = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const fresh = await client.talk(["/container/print"]).catch(() => []);
      status = readStatus(fresh.find((row) => row[".id"] === container[".id"]));
      if (status === "running") break;
    }

    if (status !== "running") {
      const logs = await client
        .talk(["/log/print"], 8000)
        .catch(() => [] as Record<string, string>[]);
      const hint = logs
        .filter((row) => /container/i.test(`${row.topics ?? ""} ${row.message ?? ""}`))
        .slice(-3)
        .map((row) => row.message ?? "")
        .join(" · ");
      return {
        error:
          `Démarrage demandé, mais le conteneur est resté « ${status || "sans état"} ».` +
          (hint ? ` Journal du routeur : ${hint}` : " Regardez /log sur le routeur."),
      };
    }

    return {
      success: true,
      summary: "Conteneur MikHmon démarré. L'accès distant devrait répondre dans quelques secondes.",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Le routeur a refusé l'opération." };
  } finally {
    client.close();
  }
}

export async function repairMikhmonRemoteAccess(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 20000);
  } catch (err) {
    return { error: err instanceof Error ? `Routeur injoignable : ${err.message}` : "Routeur injoignable." };
  }
  const log: string[] = [];
  try {
    const { ensureMikhmonTunnelAccess } = await import("./mikhmon-tunnel-access");
    await ensureMikhmonTunnelAccess(client, log);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Le routeur a refusé l'opération." };
  } finally {
    client.close();
  }

  return {
    success: true,
    summary: log.length
      ? log.join(" · ")
      : "Aucun changement : la règle visait déjà le bon conteneur.",
  };
}

export async function repairMikhmonStorage(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  after(async () => {
    let client: RouterOSClient | null = null;
    try {
      client = await connectToRouter(router, 30000);
      await migrateMikhmonToFlash(client);
    } catch {
      /* arrière-plan : l'utilisateur constatera l'état via une ré-analyse */
    } finally {
      client?.close();
    }
  });

  return {
    success: true,
    summary:
      "Migration de MikHmon vers la flash lancée (~1 à 3 min : re-téléchargement de l'image). Ré-analysez ensuite pour confirmer, puis recréez la session une dernière fois.",
  };
}

/**
 * RECONFIGURE la session MikHmon (« SafeLinkHub ») : réécrit le config.php du
 * conteneur avec les valeurs dérivées du routeur (hotspot = nom du Server
 * Profile, DNS = passerelle, IP/API fixes). Utilisé par le bouton du Diagnostic.
 */
/** Identifiants d'ouverture de MikHmon posés par SafeLinkHub (hardening.ts).
 * Réservé au propriétaire du routeur et au superadmin. */
export async function getMikhmonAdminCredentials(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const db = getDb();
  const [router] = await db
    .select({ orgId: routers.orgId, siteId: routers.siteId, enc: routers.mikhmonAdminPasswordEncrypted })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.enc) {
    return {
      summary:
        "MikHmon : identifiant « mikhmon ». Le mot de passe n'a pas été changé par SafeLinkHub (déjà personnalisé, ou pas encore sécurisé).",
    };
  }
  let password: string;
  try {
    password = decryptSecret(router.enc);
  } catch {
    return { error: "Mot de passe MikHmon illisible." };
  }
  return { password, summary: `MikHmon — identifiant : mikhmon · mot de passe : ${password}` };
}

export async function reconfigureMikhmonSession(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 30000);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await repostMikhmonSession(client, router);
    if (!res.ok) return { error: res.error };
    revalidatePath(`/admin/router/${routerId}`);
    return { success: true, summary: `Session MikHmon « SafeLinkHub » reconfigurée (hotspot ${res.hotspot}, DNS ${res.dns}).` };
  } catch (err) {
    return { error: err instanceof Error ? `Échec : ${err.message}` : "Échec de la reconfiguration." };
  } finally {
    client.close();
  }
}

/** Restaure volontairement le mot de passe MikHmon d'usine pour récupérer un accès perdu. */
export async function resetMikhmonAdminPassword(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 30000);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const conts = await client.talk(["/container/print", "=detail"]).catch(() => [] as Record<string, string>[]);
    const mk = conts.find(
      (c) => /mikhmon/i.test(String(c.name ?? "")) || /mikhmon/i.test(String(c["root-dir"] ?? "")),
    );
    if (!mk?.[".id"]) return { error: "Aucun conteneur MikHmon sur ce routeur." };
    const rootDir = String(mk["root-dir"] ?? "").replace(/^\//, "");
    const profs = await client.talk(["/ip/hotspot/profile/print", "=detail"]).catch(() => [] as Record<string, string>[]);
    const prof = profs.find((p) => p.name && p.name !== "default") ?? {};
    const hotspot = String(prof.name ?? router.name);
    const dns = String(prof["hotspot-address"] ?? "");
    const wrote = await writeMikhmonSession(
      client,
      rootDir,
      "SafeLinkHub",
      {
        ip: "11.11.11.1",
        user: router.username,
        pass: decryptSecret(router.passwordEncrypted),
        hotspot,
        dns,
        adminPassword: MIKHMON_DEFAULT_PASSWORD,
        currency: "fcfa",
        autoload: 10,
        iface: 1,
        infolp: "",
        idle: "disable",
        livereport: "enable",
      },
      mk[".id"],
    );
    if (!wrote.ok) return { error: `Écriture impossible : ${wrote.error}` };
    await db
      .update(routers)
      .set({ mikhmonAdminPasswordEncrypted: encryptSecret(MIKHMON_DEFAULT_PASSWORD), mikhmonSessionAt: new Date() })
      .where(eq(routers.id, routerId));
    revalidatePath(`/admin/router/${routerId}`);
    return { success: true, summary: "Mot de passe MikHmon restauré à 1234. Modifiez-le après récupération de l'accès." };
  } catch (err) {
    return { error: err instanceof Error ? `Échec : ${err.message}` : "Échec de la restauration du mot de passe." };
  } finally {
    client.close();
  }
}

/**
 * Sonde les ports API d'un routeur joignable par tunnel.
 *
 * Les routeurs en accès DIRECT sont hors sujet : sans tunnel il n'y a pas de
 * canal à ouvrir, et sonder depuis le serveur applicatif traverserait
 * l'internet public — ce n'est pas le même chemin que celui qui a échoué,
 * donc le résultat ne prouverait rien.
 */
async function probeRouterApiPort(router: typeof routers.$inferSelect) {
  if (!isTunnelMethod(router.connectionMethod)) return null;
  if (!router.host) return null;
  return probeApiPortWith(router.host, router.apiPort, (ip, port, timeout) =>
    openRouterTunnel(ip, port, timeout),
  );
}

/**
 * Aligne le port API enregistré sur celui que le routeur écoute VRAIMENT.
 *
 * N'écrit RIEN sur l'équipement : le port du routeur est celui que son
 * propriétaire a choisi, et le déplacer défairait un durcissement délibéré —
 * 8728 est balayé en permanence. C'est notre valeur qui avait dérivé.
 *
 * Le port n'est pas pris sur parole : on resonde avant d'écrire, sinon un
 * appel direct à cette action pourrait faire pointer SafeLinkHub n'importe où.
 */
export async function fixRouterApiPort(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  const verdict = await probeRouterApiPort(router).catch(() => null);
  if (verdict?.kind !== "mismatch") {
    return { error: "Aucun décalage de port à corriger — relancez le diagnostic." };
  }

  await db
    .update(routers)
    .set({ apiPort: verdict.found })
    .where(eq(routers.id, routerId));
  revalidatePath(`/admin/router/${routerId}`);
  return {
    success: true as const,
    message: `Port API corrigé : ${verdict.configured} → ${verdict.found}. Rien n'a été modifié sur le routeur.`,
  };
}

/**
 * AUDIT MikroTik : analyse (lecture seule) la config du routeur au regard des
 * bonnes pratiques de l'auto-setup et renvoie les constats + correctifs. Utilisé
 * par l'outil « Diagnostic » de la fiche routeur.
 */
export async function runRouterAudit(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 30000);
  } catch (err) {
    /* Un diagnostic qui abandonne sur « injoignable » renvoie l'exploitant
       vers WinBox alors que la cause est souvent chez nous : un port API
       enregistré qui ne correspond plus à celui du routeur. La sonde n'a
       besoin d'aucun identifiant, donc elle marche ici — précisément là où
       la connexion, elle, ne marche pas. */
    const sonde = await probeRouterApiPort(router).catch(() => null);
    const message =
      err instanceof Error ? err.message : "Routeur injoignable (doit être en ligne).";
    if (sonde?.kind === "mismatch") {
      const d = describeApiPortVerdict(sonde);
      return { error: `${message}. ${d.detail}`, apiPortFix: sonde };
    }
    return {
      error: `Routeur injoignable : ${message}. Il doit être en ligne pour l'analyse.`,
    };
  }
  try {
    const appHost = new URL(getAppUrl()).host;
    const desactives = await getOrgWalledGardenDisabledHosts(router.orgId).catch(() => []);
    const attendus = walledGardenHosts(appHost, desactives);
    const audit = await auditRouter(client, {
      mikhmonConfigured: Boolean(router.mikhmonSessionAt?.getTime()),
      pays: (await getOrgDial(router.orgId).catch(() => null))?.iso2,
      walledGarden: {
        l7: attendus,
        // Les motifs (regex) ne sont pas résolvables : pas d'entrée L3 possible.
        ip: attendus.filter((h) => !/[*?\\]/.test(h)),
        appHost,
        // Adresses que le routeur doit accepter en dur — voir app-ip-pin.ts.
        addresses: await resolveAppAddresses(appHost).catch(() => []),
      },
    });
    return { success: true, audit };
  } catch (err) {
    return { error: err instanceof Error ? `Échec de l'analyse : ${err.message}` : "Échec de l'analyse." };
  } finally {
    client.close();
  }
}

/**
 * PLAFOND DÉBIT (« Débit maximal ») : pose/retire un plafond agrégé + partage
 * équitable par client (PCQ) sur le hotspot. targetMbps=0 retire le plafond.
 */
export async function setRouterBandwidthCap(routerId: string, targetMbps: number) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const target = Math.max(0, Math.min(2000, Math.round(Number(targetMbps) || 0)));

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await setBandwidthCap(client, target);
    revalidatePath(`/admin/router/${routerId}`);
    return { success: true, summary: res.summary };
  } catch (err) {
    return { error: err instanceof Error ? `Échec : ${err.message}` : "Échec du plafond de débit." };
  } finally {
    client.close();
  }
}

/**
 * TEST DÉBIT (bouton « Test débit ») : mesure le débit descendant réel du WAN
 * du routeur — il télécharge un fichier de test via SA connexion Internet, le
 * tunnel ne porte que le déclenchement + le résultat.
 */
export async function speedTestRouter(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { error: "Détails de connexion du routeur manquants." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 90000);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Routeur injoignable : ${err.message}. Il doit être en ligne pour tester le débit.`
          : "Routeur injoignable (doit être en ligne).",
    };
  }
  try {
    const res = await runRouterSpeedTest(client);
    return { success: true, summary: res.summary, downMbps: res.downMbps };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Échec du test de débit.",
    };
  } finally {
    client.close();
  }
}

/** Resynchronise tous les routeurs de l'organisation (bouton "Synchroniser"
 * de la liste) — délègue à refreshStaleRouters avec un seuil nul pour forcer
 * la lecture même des routeurs synchronisés récemment. */
export async function refreshAllRouters() {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  await refreshStaleRouters(session.orgId, 0);

  revalidatePath("/admin/router");
  return { success: true };
}

export async function generateInstallScript(
  _prevState: unknown,
  formData: FormData,
) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  // Créer un tunnel d'accès distant est GRATUIT (plus d'approbation superadmin) :
  // la facturation VPN est portée par les services activés (par onglet × durée).

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Router name is required." };

  const db = getDb();
  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, session.orgId))
    .limit(1);
  if (!org) return { error: "Organization not found." };

  // Mot de passe de l'étiquette : facultatif, borné, sans caractère de contrôle.
  const factoryPassword = String(formData.get("factoryPassword") ?? "").trim();
  if (factoryPassword && (factoryPassword.length > 64 || /[\x00-\x1f]/.test(factoryPassword))) {
    return { error: "Mot de passe d'usine invalide." };
  }

  const { routerId, command } = await createVpnInstall({
    orgId: session.orgId,
    orgSlug: org.slug,
    name,
    location: readLocation(formData),
    factoryPassword: factoryPassword || undefined,
  });

  revalidatePath("/admin/settings/router-setup");
  return { success: true, routerId, command, name };
}

/**
 * Renomme un routeur — SUR LA BOX d'abord. Le nom affiché est l'identité
 * RouterOS : syncRouterStats recopie `/system identity` dans `name` à chaque
 * synchronisation. Ne changer que la base, c'est voir l'ancien nom revenir au
 * sync suivant, et un admin qui croit avoir perdu sa modification. On écrit
 * donc l'identité, puis la base ; un routeur injoignable est refusé, avec la
 * raison — plutôt qu'un renommage qui ne tiendrait pas.
 */
export async function renameRouter(routerId: string, rawName: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };

  // Une identité RouterOS accepte presque tout ; on borne la longueur et on
  // refuse les retours à la ligne, qui casseraient l'affichage partout.
  const name = rawName.replace(/[\r\n\t]+/g, " ").trim();
  if (name.length < 2) return { error: "Le nom doit faire au moins 2 caractères." };
  if (name.length > 64) return { error: "Le nom ne doit pas dépasser 64 caractères." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  if (name === router.name) return { success: true, name };

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 20000);
  } catch (err) {
    return {
      error:
        "Routeur injoignable : le nom vit sur le routeur (son identité RouterOS) et serait écrasé au " +
        "prochain sync si on ne changeait que la plateforme. Réessayez quand il est en ligne." +
        (err instanceof Error ? ` (${err.message})` : ""),
    };
  }
  try {
    await client.talk(["/system/identity/set", `=name=${name}`], 15000);
  } catch (err) {
    client.close();
    return { error: err instanceof Error ? `Le routeur a refusé le nouveau nom : ${err.message}` : "Le routeur a refusé le nouveau nom." };
  }
  client.close();

  await db.update(routers).set({ name }).where(eq(routers.id, routerId));
  revalidatePath("/admin/router");
  revalidatePath(`/admin/router/${routerId}`);
  return { success: true, name };
}

export async function deleteRouter(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);

  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Router not found." };
  }

  // If the router is still reachable over its WireGuard tunnel, strip the
  // safelinkhub-wg0 interface/peer/route from the router itself before
  // revoking the peer on the relay — otherwise the router is left with a
  // dead WireGuard config pointing at a peer slot that's about to be freed
  // and reassigned to someone else, and it just sits there retrying a
  // handshake that will never succeed. This must run BEFORE the relay-side
  // revoke below: once that peer slot is gone, the tunnel can't be reached
  // at all, so there'd be nothing left to clean up over.
  if (router.connectionMethod === "vpn" && router.status === "online") {
    try {
      const client = await connectToRouter(router, 8000);
      try {
        // RouterOS's API needs each entry's own .id to remove it — unlike
        // named objects (interfaces, bridges), peers/routes/addresses are
        // anonymous, so find-then-remove is the only way (no inline
        // [find ...] expression support over the API, only over the CLI).
        const peers = await client
          .talk(["/interface/wireguard/peers/print", "?interface=safelinkhub-wg0"])
          .catch(() => []);
        for (const peer of peers) {
          await client.talk(["/interface/wireguard/peers/remove", `=numbers=${peer[".id"]}`]).catch(() => {});
        }

        const tunnelRoutes = await client
          .talk(["/ip/route/print", "?dst-address=10.66.0.0/24", "?gateway=safelinkhub-wg0"])
          .catch(() => []);
        for (const route of tunnelRoutes) {
          await client.talk(["/ip/route/remove", `=numbers=${route[".id"]}`]).catch(() => {});
        }

        const tunnelAddresses = await client
          .talk(["/ip/address/print", "?interface=safelinkhub-wg0"])
          .catch(() => []);
        for (const address of tunnelAddresses) {
          await client.talk(["/ip/address/remove", `=numbers=${address[".id"]}`]).catch(() => {});
        }

        // Last on purpose: removing the interface itself is what actually
        // kills the tunnel our own connection is running over, so anything
        // after it would never get a response anyway.
        await client.talk(["/interface/wireguard/remove", "=numbers=safelinkhub-wg0"]).catch(() => {});
      } finally {
        client.close();
      }
    } catch {
      // Router unreachable despite status="online" (stale status, tunnel
      // already down, etc.) — nothing to clean up on-device, fall through
      // to removing the SafeLinkHub-side records regardless.
    }
  }

  // Free up the peer slot on the relay so it doesn't linger forever.
  try {
    if (router.connectionMethod === "vpn" && router.wgPeerPublicKey) {
      await revokeVpnPeer(router.wgPeerPublicKey);
    } else if ((router.connectionMethod === "openvpn" || router.connectionMethod === "sstp") && router.tunnelIp) {
      const [org] = await db
        .select({ slug: organizations.slug })
        .from(organizations)
        .where(eq(organizations.id, router.orgId))
        .limit(1);
      if (org) {
        const peer = `${org.slug}-${router.name}`;
        await (router.connectionMethod === "sstp" ? revokeSstpPeer(peer) : revokeOpenvpnPeer(peer));
      }
    }
  } catch {
    // Best-effort: the relay might be unreachable, but we still want the
    // router record itself removed from SafeLinkHub.
  }

  /* Le tableau MikHmon du relais part AVEC le routeur.
     La ligne router_mikhmon_cloud_instances disparaît en cascade, mais rien
     n'enlevait le CONTENEUR : il restait à tourner sur le relais, sans plus
     aucune trace en base pour le retrouver. Un parc en a accumulé ainsi,
     chacun consommant un port et sa part de mémoire — et le jour où le même
     routeur revenait avec le même identifiant, sa recréation butait sur
     « container name is already in use ». Best-effort comme le reste : un
     relais injoignable ne doit pas empêcher de retirer le routeur. */
  try {
    const { removeCloudMikhmonInstance } = await import("./mikhmon-cloud");
    // Le routeur disparaît : son instance aussi, données comprises.
    await removeCloudMikhmonInstance(routerId, { purgeData: true });
  } catch {
    // Le conteneur survivra ; provisionCloudMikhmon sait désormais le retirer
    // avant d'en créer un du même nom.
  }

  await db.delete(routers).where(eq(routers.id, routerId));

  revalidatePath("/admin/router");
  revalidatePath("/admin/settings/router-setup");
  revalidatePath("/admin/remote-access");
  return { success: true };
}

/**
 * "Réinitialiser le processus" used to just delete SafeLinkHub's own DB
 * row (same as "Supprimer le routeur") — the live RouterOS device kept
 * every interface/bridge/peer SafeLinkHub had configured, so re-running
 * the wizard against the same physical router started from a half-
 * configured state instead of a clean one, and WinBox still showed the
 * old WireGuard tunnel/peer indefinitely. This sends an actual factory
 * reset (/system/reset-configuration, no-defaults — wipes everything,
 * not just back to RouterOS's stock defaults) to the live device first,
 * best-effort, then does the same SafeLinkHub-side cleanup deleteRouter
 * does. The reset command reboots the router immediately and never
 * returns a normal reply, so a thrown/timed-out call here is treated as
 * "command was sent", not a failure — the device's own factory-reset is
 * what's authoritative on whether it actually cleared.
 */
export async function resetRouterDevice(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);

  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Router not found." };
  }

  let deviceReset = false;
  try {
    const client = await connectToRouter(router, 8000);
    try {
      // Matches the exact CLI form confirmed working directly on-device —
      // skip-backup=yes used to be sent too, and its error (if RouterOS
      // rejected it) was being silently swallowed by a blanket .catch,
      // which then unconditionally reported deviceReset=true regardless
      // of whether the command actually ran. The reset itself reboots the
      // router immediately with no normal reply, so the connection
      // dropping/timing out here IS the expected success signal — but a
      // real rejection (bad parameter, permission denied) must still
      // surface instead of being masked the same way.
      await client.talk(["/system/reset-configuration", "=no-defaults=yes"]);
      deviceReset = true;
    } catch (err) {
      // RouterOS reboots almost immediately on a valid reset-configuration
      // call, so the connection dropping/timing out IS the expected
      // success signal here, not a failure — but a genuine rejection
      // (bad parameter, permission denied) replies with a normal !trap
      // first and never reboots, and that one must still be surfaced.
      // client.ts's talk() turns a !trap into an Error carrying RouterOS's
      // own =message= text — those don't look like network/socket
      // failures, which is what distinguishes the two cases here.
      const msg = err instanceof Error ? err.message : "";
      const looksLikeConnectionDrop = /econnreset|closed|timeout|not connected|length prefix|EOF/i.test(
        msg,
      );
      deviceReset = looksLikeConnectionDrop || msg === "";
    } finally {
      client.close();
    }
  } catch {
    // Router unreachable — nothing to reset on-device, fall through to
    // removing the SafeLinkHub-side records regardless.
  }

  try {
    if (router.connectionMethod === "vpn" && router.wgPeerPublicKey) {
      await revokeVpnPeer(router.wgPeerPublicKey);
    } else if ((router.connectionMethod === "openvpn" || router.connectionMethod === "sstp") && router.tunnelIp) {
      const [org] = await db
        .select({ slug: organizations.slug })
        .from(organizations)
        .where(eq(organizations.id, router.orgId))
        .limit(1);
      if (org) {
        const peer = `${org.slug}-${router.name}`;
        await (router.connectionMethod === "sstp" ? revokeSstpPeer(peer) : revokeOpenvpnPeer(peer));
      }
    }
  } catch {
    // Best-effort: the relay might be unreachable, but we still want the
    // router record itself removed from SafeLinkHub.
  }

  await db.delete(routers).where(eq(routers.id, routerId));

  revalidatePath("/admin/router");
  revalidatePath("/admin/settings/router-setup");
  revalidatePath("/admin/remote-access");
  return {
    success: true,
    deviceReset,
    message: deviceReset
      ? "Commande de réinitialisation envoyée au routeur — il redémarre à l'état d'usine. Reconnectez-vous-y directement (WinBox/MAC) pour le relier à nouveau."
      : "Routeur inaccessible — seule la configuration SafeLinkHub a été supprimée. Réinitialisez l'appareil manuellement (bouton reset) avant de le relier à nouveau.",
  };
}

/**
 * Réinitialiser le ROUTEUR (sans le retirer du parc), selon un des modes de
 * routeros-reset.ts. À la différence de resetRouterDevice — qui efface ET
 * supprime la fiche SafeLinkHub — on garde la fiche : le routeur retombe
 * hors-ligne (tunnel coupé) et sera à re-provisionner, mais son historique
 * reste. Même détection « reboot = succès » que resetRouterDevice : la commande
 * redémarre l'appareil sans réponse normale, donc une coupure APRÈS l'envoi est
 * le signal de réussite, alors qu'un vrai refus (!trap) doit remonter.
 */
export async function resetRouterConfiguration(routerId: string, mode: ResetMode) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  if (!isResetMode(mode)) return { error: "Mode de réinitialisation inconnu." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 8000);
  } catch {
    return {
      error:
        "Routeur injoignable — impossible d'envoyer la réinitialisation. Réinitialisez l'appareil manuellement (bouton reset) ou réessayez quand il est en ligne.",
    };
  }
  try {
    await client.talk(resetCommand(mode));
  } catch (err) {
    // Coupure/timeout = le reboot a eu lieu (succès). Un !trap (mauvais
    // paramètre, permission) répond AVANT de redémarrer et doit remonter.
    const msg = err instanceof Error ? err.message : "";
    const looksLikeConnectionDrop = /econnreset|closed|timeout|not connected|length prefix|EOF/i.test(msg);
    if (!looksLikeConnectionDrop && msg !== "") {
      try { client.close(); } catch { /* best-effort */ }
      return { error: `RouterOS a refusé la réinitialisation : ${msg}` };
    }
  } finally {
    try { client.close(); } catch { /* best-effort */ }
  }

  revalidatePath(`/admin/router/${routerId}`);
  return {
    summary: `Réinitialisation « ${resetModeSpec(mode).label} » envoyée — ${router.name} redémarre et sort du parc. Reliez-le à nouveau (WinBox/MAC) une fois redémarré.`,
  };
}

export async function generateOpenvpnInstallScript(
  _prevState: unknown,
  formData: FormData,
) {
  return createTunnelInstallCommand(formData, "openvpn");
}

/**
 * SSTP : même parcours qu'OpenVPN, mais sur le port 443 — pour les routeurs
 * (RouterOS 6 surtout) dont le réseau ne laisse sortir que le web.
 */
export async function generateSstpInstallScript(
  _prevState: unknown,
  formData: FormData,
) {
  return createTunnelInstallCommand(formData, "sstp");
}

/** Commande d'installation d'un tunnel OpenVPN ou SSTP (le script vit côté route). */
async function createTunnelInstallCommand(formData: FormData, method: "openvpn" | "sstp") {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  // Créer un tunnel d'accès distant est GRATUIT (plus d'approbation superadmin) :
  // la facturation VPN est portée par les services activés (par onglet × durée).

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Router name is required." };

  const db = getDb();
  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, session.orgId))
    .limit(1);
  if (!org) return { error: "Organization not found." };

  // The tunnel credentials themselves are allocated lazily when the router
  // actually fetches the script (see the install-openvpn / install-sstp route
  // handlers) so that they never need to be persisted server-side.
  const apiPassword = randomBytes(18).toString("base64url");
  const installToken = randomUUID();

  const [router] = await db
    .insert(routers)
    .values({
      orgId: session.orgId,
      name,
      apiPort: 8728,
      username: API_USERNAME,
      passwordEncrypted: encryptSecret(apiPassword),
      status: "pending",
      connectionMethod: method,
      installTokenHash: hashToken(installToken),
      installTokenExpiresAt: new Date(Date.now() + INSTALL_TOKEN_TTL_MS),
      relayShard: await nextRelayShard(db),
    })
    .returning();

  const appUrl = getAppUrl();

  const scriptUrl = `${appUrl}/api/router/v1/${org.slug}/scripts/install-${method}`;
  const fetchMode = scriptUrl.startsWith("https://") ? "https" : "http";
  const file = method === "sstp" ? "sstp.rsc" : "ovpn.rsc";
  const command = `/tool fetch url="${scriptUrl}" http-header-field="Authorization: Bearer ${installToken}" dst-path="${file}" mode=${fetchMode}; :delay 2s; /import file-name="${file}"; :delay 1s; /file remove "${file}"`;

  revalidatePath("/admin/settings/router-setup");
  revalidatePath("/admin/remote-access");
  return { success: true, routerId: router.id, command };
}

export async function checkRouterConnection(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [router] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);

  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Router not found." };
  }
  if (router.status === "online") {
    revalidatePath("/admin/router");
    revalidatePath("/admin/settings/router-setup");
    return { connected: true };
  }
  if (!router.host || !router.username || !router.passwordEncrypted) {
    return { connected: false };
  }

  const result = await syncRouterStats(routerId, {
    timeoutMs: 15000,
    markOfflineOnFailure: false,
  });
  // Le tunnel marche : inutile de laisser croire à un script raté.
  if ("serialBlocked" in result && result.serialBlocked) {
    return { connected: false, blocked: { serial: result.serialBlocked, superadmin: isSuperAdmin(session.role) } };
  }
  if (!result.success) return { connected: false };

  revalidatePath("/admin/router");
  revalidatePath("/admin/settings/router-setup");
  return { connected: true };
}


/**
 * Laisser passer MikHmon EN LOCAL (depuis le Wi-Fi) sur UN routeur : pose le
 * dst-nat 8087 et la règle hotspot manquants. Voir mikhmon-local-access.ts.
 */
export async function fixRouterMikhmonLocalAccess(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return { error: err instanceof Error ? `Routeur injoignable : ${err.message}. Il doit être en ligne.` : "Routeur injoignable (doit être en ligne)." };
  }
  try {
    const r = await ensureMikhmonLocalAccess(client);
    if (!r.gateway) return { success: true as const, summary: r.note ?? "Aucun hotspot : rien à ouvrir." };
    revalidatePath(`/admin/router/${routerId}`);
    const parts = [
      r.natAdded ? "redirection 8087 ajoutée" : null,
      r.preHotspotNatAdded ? "redirection pre-hotspot ajoutée (client connecté)" : null,
      r.walledGardenAdded ? "règle hotspot ajoutée" : null,
      r.containerWalledGardenAdded ? "accès conteneur autorisé" : null,
    ].filter(Boolean);
    return {
      success: true as const,
      summary: parts.length
        ? `Accès local MikHmon ouvert (${parts.join(", ")}). Ouvrez http://${r.gateway}:8087 depuis le Wi-Fi.`
        : `Accès local déjà ouvert. Ouvrez http://${r.gateway}:8087 depuis le Wi-Fi.`,
    };
  } catch (err) {
    return { error: err instanceof Error ? `Échec : ${err.message}` : "Échec de l'ouverture de l'accès local MikHmon." };
  } finally {
    client.close();
  }
}

/** Idem sur TOUTE la flotte de l'organisation (superadmin : tout le parc). */
export async function fixAllRoutersMikhmonLocalAccess(): Promise<
  { error: string } | { success: true; routersScanned: number; opened: string[]; already: string[]; unreachable: string[] }
> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const db = getDb();
  const fleet = await db
    .select()
    .from(routers)
    .where(isSuperAdmin(session.role) ? isNotNull(routers.id) : and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)));
  if (fleet.length === 0) return { error: "Aucun routeur enregistré." };

  const opened: string[] = [];
  const already: string[] = [];
  const unreachable: string[] = [];
  for (const router of fleet) {
    let client: RouterOSClient;
    try {
      client = await connectToRouter(router);
    } catch {
      unreachable.push(router.name);
      continue;
    }
    try {
      const r = await ensureMikhmonLocalAccess(client);
      if (r.gateway && (r.natAdded || r.preHotspotNatAdded || r.walledGardenAdded || r.containerWalledGardenAdded)) opened.push(router.name);
      else if (r.gateway) already.push(router.name);
    } catch {
      unreachable.push(router.name);
    } finally {
      client.close();
    }
  }
  return { success: true, routersScanned: fleet.length, opened, already, unreachable };
}
