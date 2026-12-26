"use server";

import { chargeWalletAtomically } from "@/lib/wallet/charge";


import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  routerMikhmonCloudInstances,
  routerPortForwards,
  routers,
  organizations,
} from "@/lib/db/schema";
import { getVpnQuotaStatus, shouldChargeVpnActivation } from "@/lib/billing/vpn-quota";
import { getRouterVpnQuotaFields } from "@/lib/billing/router-vpn-quota";
import { getSession, isSuperAdmin, requireCapability, type SessionPayload } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { getSafecoinAccount } from "@/lib/safecoin/ledger";
import { chargeVpnActivation } from "@/lib/safecoin/service-charges";
import { revokePortForward } from "./relay";
import { isWebAccessService } from "./remote-access-host";
import {
  evaluateRemoteAccessGate,
  consumeRemoteAccessAuthorization,
} from "@/lib/billing/remote-access-authorization-service";
import { connectToRouter } from "./router-sync";
import type { RouterOSClient } from "./client";
import type { BillingPeriod } from "./billing-plans";
import { expiresAtFor, openForwardForRouter, withForwardLock } from "./open-forward";
import { remoteAccessPriceFcfa } from "@/lib/billing/remote-access-gate-config";
import { getWalletBalanceCents } from "@/lib/wallet/balance";
import { messageSoldeInsuffisant, verdictDebitWallet } from "./activation-billing";
import { removeCloudMikhmonInstance } from "./mikhmon-cloud";
import { parseEdition } from "./mikhmon-editions";
import { normalizeCustomSlug } from "./mikhmon-cloud-domain";

export type { BillingPeriod } from "./billing-plans";

/**
 * "No VPN client needed" remote access: a public relay_ip:port that DNATs
 * straight to a connected router's WinBox (8291) or WebFig (80) port, so
 * any device — phone or PC, no app install, no VPN config — can just point
 * WinBox or a browser at it directly. Trade-off: that port is then
 * reachable by anyone who finds it, protected only by the router's own
 * login, same exposure model as giving the router a public IP.
 */

// provisionHotspotStack's hardening step disables RouterOS's own ssh
// service (/ip/service set ssh disabled=yes) — without re-enabling it here,
// toggling on the "ssh" relay forward just opens a public port to nothing,
// and tools like FileZilla (SFTP) get connection-refused even though the
// forward itself looks "Public" in the UI.
async function setSshServiceEnabled(client: RouterOSClient, enabled: boolean) {
  await client.talk(["/ip/service/set", "=numbers=ssh", `=disabled=${enabled ? "no" : "yes"}`]);
}

export async function listPortForwards(routerId: string) {
  const session = await getSession();
  if (!session) return [];

  const db = getDb();
  const [router] = await db
    .select({ orgId: routers.orgId, siteId: routers.siteId })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) return [];

  return db
    .select()
    .from(routerPortForwards)
    .where(eq(routerPortForwards.routerId, routerId));
}

/**
 * Charges the org's wallet for a newly-activated plan — split out from
 * enablePortForwardForRouter so only an admin explicitly choosing a plan
 * through the authenticated action below ever gets billed.
 */
async function chargeWalletForActivation(opts: {
  orgId: string;
  userId: string;
  forwardId: string;
  service: string;
  billingPeriod: BillingPeriod;
  routerName: string;
  priceFcfa: number;
}) {
  await chargeWalletAtomically({
    orgId: opts.orgId,
    type: "charge",
    amountCents: opts.priceFcfa,
    note: `${opts.service} — ${opts.routerName}`,
    relatedForwardId: opts.forwardId,
    createdBy: opts.userId,
  }, async () => undefined);
}

export async function enablePortForward(
  routerId: string,
  service: string,
  billingPeriod: BillingPeriod = "monthly",
  /* Édition MikHmon choisie à l'écran. Traversée en clair depuis le client :
     `parseEdition` la ramène de toute façon à v6 ou v7, donc rien d'inattendu
     n'atteint le nom d'image passé à `docker run`. */
  editionRaw?: string,
  /* Sous-domaine choisi à l'écran. Vide = celui dérivé du nom du routeur. */
  slugRaw?: string,
  /* Adresse MikHmon : « relay » (conteneur du routeur, sX.safelinkhub.io:port)
     ou « cloud » (sous-domaine dédié). Toute autre valeur = cloud. */
  mikhmonModeRaw?: string,
) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  /* Refus AVANT tout travail : un sous-domaine invalide doit répondre par la
     phrase que l'exploitant peut corriger, pas par une erreur de Traefik une
     minute plus tard. Vide = on garde le nom dérivé, ce n'est pas une erreur. */
  let slugValide: string | undefined;
  if (slugRaw && slugRaw.trim()) {
    const verdict = normalizeCustomSlug(slugRaw);
    if (!verdict.ok) return { error: verdict.erreur };
    slugValide = verdict.slug;
  }

  // De la porte de paiement à sa consommation, un seul à la fois (voir open-forward.ts).
  return withForwardLock(routerId, service, () =>
    activateForSession(session, routerId, service, billingPeriod, editionRaw, slugValide, mikhmonModeRaw),
  );
}

async function activateForSession(
  session: SessionPayload,
  routerId: string,
  service: string,
  billingPeriod: BillingPeriod,
  editionRaw?: string,
  slugValide?: string,
  mikhmonModeRaw?: string,
) {
  const db = getDb();
  const [router] = await db
    .select({ orgId: routers.orgId, siteId: routers.siteId, name: routers.name })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Router not found." };
  }

  const [org] = await db
    .select({ createdAt: organizations.createdAt })
    .from(organizations)
    .where(eq(organizations.id, session.orgId))
    .limit(1);
  // Quota applicable à CE routeur : sa surcharge si le superadmin lui en a
  // posé une, sinon celui de l'organisation.
  const quotaFields = await getRouterVpnQuotaFields(routerId, session.orgId);

  // TEMPORAIRE — porte de monétisation manuelle : hors superadmin, activer un
  // accès distant exige une autorisation validée (et non consommée) pour ce
  // (routeur, service). C'est le verrou serveur, indépendant de l'UI. Ne
  // s'applique à toute activation exposant un port public. TODO: Remplacer
  // par système de paiement intégré.
  const gate = await evaluateRemoteAccessGate(session, routerId, service, billingPeriod);
  if (!gate.ok) {
    return {
      error:
        "Accès distant payant : votre paiement doit être validé par l'administrateur avant d'activer ce service.",
      needsAuthorization: true as const,
    };
  }

  // La durée ouverte est celle qui a été PAYÉE, pas celle affichée à l'écran.
  if (gate.reason === "authorized") billingPeriod = gate.billingPeriod;

  const superadmin = isSuperAdmin(session.role);
  const quota = getVpnQuotaStatus(quotaFields);
  // A superadmin session is an operational override: it must not inherit the
  // organization owner's free-quota expiry when repairing or provisioning a
  // router from the admin account.
  const quotaExpiry = !superadmin && quota.free && quota.expiresAt ? quota.expiresAt : null;
  const temporaryGrantExpiry = gate.reason === "temporary_grant" ? gate.expiresAt : null;
  const freeExpiry = [quotaExpiry, temporaryGrantExpiry]
    .filter((value): value is Date => Boolean(value))
    .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  /* Un accès OFFERT dure toute la période offerte, pas la tranche choisie à
     l'écran : rien n'est débité, donc « mensuel » n'a aucun sens ici. Avant,
     un routeur doté de 12 mois gratuits recevait des accès d'un mois que
     l'exploitant devait réactiver chaque mois (ASSOINDE-HOTSPOT, 11/09/2026). */
  const isFreeCapped = Boolean(freeExpiry);
  const effectiveExpiry = freeExpiry ?? expiresAtFor(billingPeriod);
  const freeLabel = temporaryGrantExpiry && (!quotaExpiry || temporaryGrantExpiry <= quotaExpiry)
    ? "temporary_grant"
    : "free_until";

  const result = await openForwardForRouter(
    routerId,
    service,
    billingPeriod,
    superadmin,
    isFreeCapped ? effectiveExpiry : null,
    isFreeCapped ? freeLabel : null,
    parseEdition(editionRaw),
    slugValide,
    mikhmonModeRaw === "relay" ? "relay" : "cloud",
  );

  const priceFcfa = remoteAccessPriceFcfa(service, billingPeriod);

  // Activation réussie via une autorisation manuelle : on la consomme (une par
  // paiement) et on NE débite PAS le wallet (paiement déjà fait hors-app).
  if (result.success && result.created && gate.reason === "authorized") {
    await consumeRemoteAccessAuthorization(gate.authorizationId);
  }

  if (result.success && result.created) {
    // Superadmin-granted VPN quota is separate from wallet transactions:
    // free_until/unlimited never writes a charge, paid forces charging, and
    // default preserves the original one-year trial behavior.
    const shouldCharge =
      // Paiement déjà réglé hors-app via l'autorisation manuelle → pas de
      // débit wallet en plus (la porte remplace la facturation wallet).
      gate.reason !== "authorized" &&
      gate.reason !== "temporary_grant" &&
      gate.reason !== "quota" &&
      shouldChargeVpnActivation({
        isSuperAdmin: isSuperAdmin(session.role),
        orgCreatedAt: org?.createdAt ?? null,
        vpnQuotaMode: quotaFields.vpnQuotaMode ?? "default",
        vpnQuotaExpiresAt: quotaFields.vpnQuotaExpiresAt,
      });

    if (shouldCharge) {
      // Les organisations qui ont déjà commencé à utiliser Safecoin sont
      // débitées en SC. Les organisations historiques sans compte SC gardent
      // le portefeuille XOF jusqu'à leur première recharge Safecoin.
      const safecoinAccount = await getSafecoinAccount(session.orgId);
      if (safecoinAccount) {
        const charge = await chargeVpnActivation({
          orgId: session.orgId,
          userId: session.userId,
          forwardId: result.forwardId,
          service,
          billingPeriod,
          routerName: router.name,
          baseFcfa: priceFcfa,
        });
        if (!charge.created) {
          // Ne pas laisser un accès public actif sans paiement confirmé.
          await disablePortForward(result.forwardId);
          return {
            error:
              charge.error === "INSUFFICIENT_BALANCE"
                ? "Solde Safecoin insuffisant pour activer cet accès distant."
                : "Le débit Safecoin n'a pas pu être confirmé.",
          };
        }
      } else {
        /* LE SOLDE EST VÉRIFIÉ AVANT LE DÉBIT, comme sur la voie Safecoin.
           Cette branche écrivait la ligne de charge sans jamais le regarder :
           un portefeuille vide — ou déjà négatif — laissait l'accès s'ouvrir.
           Deux comportements opposés pour un même geste, selon l'ancienneté de
           l'organisation. */
        const solde = await getWalletBalanceCents(session.orgId);
        const verdict = verdictDebitWallet(solde, priceFcfa);
        if (!verdict.ok) {
          // Même règle que Safecoin : pas d'accès ouvert sans paiement.
          await disablePortForward(result.forwardId);
          return { error: messageSoldeInsuffisant(verdict.manqueCents) };
        }
        try {
        await chargeWalletForActivation({
          orgId: session.orgId,
          userId: session.userId,
          forwardId: result.forwardId,
          service,
          billingPeriod,
          routerName: router.name,
          priceFcfa,
        });
        } catch {
          const cleanup = await disablePortForward(result.forwardId);
          return { error: cleanup.error
            ? "Débit portefeuille refusé. La fermeture de l’accès distant a échoué ; contactez le support."
            : "Débit portefeuille refusé ; l’accès distant a été refermé. Actualisez le solde." };
        }
      }
    }
  }

  revalidatePath("/admin/remote-access");
  revalidatePath("/admin/mikhmon-online");
  revalidatePath("/admin/router");
  revalidatePath("/admin/billing");
  return result;
}

export async function disablePortForward(forwardId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [forward] = await db
    .select()
    .from(routerPortForwards)
    .where(eq(routerPortForwards.id, forwardId))
    .limit(1);
  if (!forward) return { error: "Forward not found." };

  const [router] = await db
    .select({ orgId: routers.orgId, siteId: routers.siteId })
    .from(routers)
    .where(eq(routers.id, forward.routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Forward not found." };
  }

  const [cloud] =
    forward.service === "mikhmon"
      ? await db
          .select({ id: routerMikhmonCloudInstances.id, localPort: routerMikhmonCloudInstances.localPort })
          .from(routerMikhmonCloudInstances)
          .where(eq(routerMikhmonCloudInstances.routerId, forward.routerId))
          .limit(1)
      : [undefined];
  try {
    if (cloud && forward.targetPort === cloud.localPort) {
      await removeCloudMikhmonInstance(forward.routerId);
    } else {
      await revokePortForward(
        forward.tunnelIp,
        forward.targetPort,
        forward.publicPort,
        isWebAccessService(forward.service),
      );
    }
  } catch (err) {
    return {
      error: err instanceof Error ? `Could not revoke: ${err.message}` : "Could not revoke.",
    };
  }

  if (forward.service === "ssh") {
    const [fullRouter] = await db
      .select()
      .from(routers)
      .where(eq(routers.id, forward.routerId))
      .limit(1);
    if (fullRouter) {
      let client: RouterOSClient | null = null;
      try {
        client = await connectToRouter(fullRouter);
        await setSshServiceEnabled(client, false);
      } catch {
        // Non-fatal — the public forward is already gone, so ssh isn't
        // reachable from outside anymore even if the service stays on.
      } finally {
        client?.close();
      }
    }
  }

  await db.delete(routerPortForwards).where(eq(routerPortForwards.id, forwardId));

  revalidatePath("/admin/remote-access");
  revalidatePath("/admin/router");
  return { success: true };
}
