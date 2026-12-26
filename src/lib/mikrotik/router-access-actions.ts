"use server";

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerMikhmonCloudInstances, routerPortForwards, routers, vpnAccessAuditEvents } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { buildAccessLink } from "./access-link";
import { decryptSecret } from "./crypto";
import { getRelayPublicHost } from "./relay";
import { ACCES, type AccesKind } from "./router-access";

const lireSecret = (enc: string | null) => {
  try {
    return enc ? decryptSecret(enc) : null;
  } catch {
    return null;
  }
};

/**
 * Identifiants et adresse d'un accès, pour la carte de l'agent. Le secret va du
 * serveur au navigateur de l'utilisateur : le modèle ne le voit jamais. Chaque
 * lecture est journalisée, comme dans le coffre des accès.
 */
export async function revealRouterAccess(routerId: string, kind: AccesKind) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Votre rôle ne permet pas de voir les accès d'un routeur." };
  const acces = Object.hasOwn(ACCES, kind) ? ACCES[kind] : null;
  if (!acces) return { error: "Accès inconnu." };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  const [[forward], [cloud]] = await Promise.all([
    db
      .select()
      .from(routerPortForwards)
      .where(and(eq(routerPortForwards.routerId, routerId), eq(routerPortForwards.service, acces.service), eq(routerPortForwards.status, "active")))
      .limit(1),
    db.select().from(routerMikhmonCloudInstances).where(eq(routerMikhmonCloudInstances.routerId, routerId)).limit(1),
  ]);
  await db.insert(vpnAccessAuditEvents).values({
    actorUserId: session.userId,
    orgId: router.orgId,
    routerId,
    action: "credentials_revealed",
  });

  const mikhmon = kind === "mikhmon";
  const identifiant = mikhmon ? "mikhmon" : "admin";
  const domaine = mikhmon && cloud?.status === "active" ? cloud.domain : null;
  const lien = forward
    ? buildAccessLink(acces.service, domaine ?? (getRelayPublicHost(router.relayShard) || null), forward.publicPort, identifiant, domaine)
    : { publicAddress: null, accessUrl: null };
  return {
    success: true as const,
    identifiant,
    motDePasse: mikhmon
      ? lireSecret(router.mikhmonAdminPasswordEncrypted)
      : (lireSecret(router.adminPasswordEncrypted) ?? lireSecret(router.factoryPasswordEncrypted)),
    /** Mot de passe de l'étiquette : a pu être changé depuis sur le routeur. */
    usine: !mikhmon && !router.adminPasswordEncrypted && Boolean(router.factoryPasswordEncrypted),
    adresse: lien.publicAddress,
    lien: lien.accessUrl,
  };
}
