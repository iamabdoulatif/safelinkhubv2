// Fermeture des accès distants arrivés à leur date de fin. Appelé par le cron
// voucher-expiry-sync (toutes les 2 min) : pas de nouvelle entrée de crontab.

import { and, asc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerMikhmonCloudInstances, routerPortForwards, routers, users } from "@/lib/db/schema";
import { sendNoticeEmail } from "@/lib/auth/email";
import { isWhatsappAlertsAvailable, sendWhatsappAlert } from "@/lib/notifications/notification-delivery";
import { toInternationalDigits } from "@/lib/notifications/whatsapp-shared";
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

/** L'accès sera-t-il fermé à sa date de fin ? Non s'il reste couvert au-delà. */
export function willClose(until: Date | null | undefined, expiresAt: Date): boolean {
  return until === undefined || (until !== null && until <= expiresAt);
}

async function coverage(orgId: string, forward: typeof routerPortForwards.$inferSelect, now: Date) {
  const quota = getVpnQuotaStatus(await getRouterVpnQuotaFields(forward.routerId, orgId), now);
  const grant = await findUsableRemoteAccessGrant(orgId, forward.routerId, forward.service);
  return stillCoveredUntil(quota, grant?.expiresAt ?? null);
}

const SERVICE_NAMES: Record<string, string> = { winbox: "WinBox", webfig: "WebFig", ssh: "SSH", mikhmon: "MikHmon" };
const REMIND_DAYS = 7;
const day = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Abidjan" });

/**
 * Prévient les administrateurs de l'org 7 jours avant la fermeture d'un accès.
 * Un seul e-mail par org et par passage ; expiry_notified_at évite les
 * doublons et revient à null si l'envoi échoue (nouvel essai au passage suivant).
 */
export async function remindExpiringRemoteAccess(now = new Date(), limit = 200) {
  const db = getDb();
  const rows = await db
    .select({ forward: routerPortForwards, orgId: routers.orgId, routerName: routers.name })
    .from(routerPortForwards)
    .innerJoin(routers, eq(routers.id, routerPortForwards.routerId))
    .where(and(
      eq(routerPortForwards.status, "active"),
      isNull(routerPortForwards.expiryNotifiedAt),
      gte(routerPortForwards.expiresAt, now),
      lt(routerPortForwards.expiresAt, new Date(now.getTime() + REMIND_DAYS * 86_400_000)),
    ))
    .orderBy(asc(routerPortForwards.expiresAt))
    .limit(limit);

  const byOrg = new Map<string, { id: string; line: string; expiresAt: Date }[]>();
  for (const { forward, orgId, routerName } of rows) {
    const [claimed] = await db
      .update(routerPortForwards)
      .set({ expiryNotifiedAt: now })
      .where(and(eq(routerPortForwards.id, forward.id), isNull(routerPortForwards.expiryNotifiedAt)))
      .returning({ id: routerPortForwards.id });
    if (!claimed || !forward.expiresAt) continue;
    // Couvert au-delà de sa date (quota gratuit, octroi) : pas fermé, pas de rappel.
    if (!willClose(await coverage(orgId, forward, now), forward.expiresAt)) continue;
    const list = byOrg.get(orgId) ?? [];
    list.push({ id: forward.id, expiresAt: forward.expiresAt, line: `• ${routerName} — ${SERVICE_NAMES[forward.service] ?? forward.service} : le ${day(forward.expiresAt)}` });
    byOrg.set(orgId, list);
  }

  let reminded = 0, failed = 0;
  for (const [orgId, items] of byOrg) {
    const admins = await db
      .select({ email: users.email, whatsapp: users.whatsapp, phone: users.phone, dial: users.phoneDialCode })
      .from(users)
      .where(and(eq(users.orgId, orgId), inArray(users.role, ["admin", "superadmin"]), eq(users.emailVerified, true)));
    if (!admins.length) continue;
    const first = day(items[0].expiresAt);
    const ok = await sendNoticeEmail(
      admins.map((a) => a.email),
      `accès distant fermé le ${first} sans prolongation`,
      items.length > 1 ? "Vos accès distants arrivent à leur fin" : "Votre accès distant arrive à sa fin",
      [
        "Bonjour,",
        "Sans prolongation, ces accès distants seront fermés à la date indiquée :",
        ...items.map((i) => i.line),
        "Pour les garder, ouvrez la page Accès distant et cliquez sur « Prolonger » : les jours qui restent s'ajoutent à la nouvelle période.",
        "Un accès fermé puis racheté peut recevoir une nouvelle adresse.",
      ],
      "Prolonger mes accès",
      "/admin/remote-access",
    ).catch(() => false);
    if (ok) {
      reminded++;
      // WhatsApp en plus, au numéro du compte, une fois l'e-mail parti (un échec
      // d'e-mail rejoue tout le rappel : pas de WhatsApp en double).
      if (isWhatsappAlertsAvailable()) {
        const text = `${items.length > 1 ? `${items.length} accès distants seront fermés` : "Un accès distant sera fermé"} le ${first} sans prolongation. Pour prolonger : safelinkhub.io, page Accès distant.`;
        const numbers = new Set(admins.map((a) => toInternationalDigits(a.whatsapp || a.phone, a.dial)).filter((d): d is string => Boolean(d)));
        await Promise.all([...numbers].map((d) => sendWhatsappAlert(d, text).catch(() => null)));
      }
      continue;
    }
    failed++;
    await db.update(routerPortForwards).set({ expiryNotifiedAt: null }).where(inArray(routerPortForwards.id, items.map((i) => i.id)));
  }
  return { reminded, failed };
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
    const until = await coverage(orgId, forward, now);
    if (until !== undefined) {
      await db.update(routerPortForwards).set({ expiresAt: until, expiryNotifiedAt: null }).where(eq(routerPortForwards.id, forward.id));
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
