"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { connectToRouter } from "./router-sync";
import { decryptSecret, encryptSecret } from "./crypto";

/**
 * Compte WinBox « admin » d'un routeur : mot de passe d'usine (étiquette) et
 * celui choisi à la fin de l'auto-setup, gardés chiffrés. Réservé au
 * propriétaire du routeur (comme les identifiants MikHmon).
 */

const ADMIN = "admin";

const readSecret = (enc: string | null) => {
  if (!enc) return null;
  try {
    return decryptSecret(enc);
  } catch {
    return null;
  }
};

/** Règle du mot de passe admin : 8 à 64 caractères imprimables. */
function adminPasswordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 8) return "Au moins 8 caractères.";
  if (password.length > 64) return "64 caractères au plus.";
  if (/[\x00-\x1f\x7f]/.test(password)) return "Caractères invisibles interdits.";
  return null;
}

export async function getWinboxCredentials(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const [router] = await getDb()
    .select({
      orgId: routers.orgId,
      siteId: routers.siteId,
      factory: routers.factoryPasswordEncrypted,
      admin: routers.adminPasswordEncrypted,
      changedAt: routers.adminPasswordChangedAt,
    })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };
  return {
    username: ADMIN,
    factoryPassword: readSecret(router.factory),
    adminPassword: readSecret(router.admin),
    changedAt: router.changedAt?.toISOString() ?? null,
  };
}

/**
 * Change le mot de passe du compte « admin » SUR LE ROUTEUR (par le compte de
 * service, qui a le droit « policy »), puis le garde chiffré. Si le SaaS se
 * connecte lui-même en admin (méthode API directe), son identifiant suit.
 */
export async function setRouterAdminPassword(routerId: string, password: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const problem = adminPasswordProblem(password);
  if (problem) return { error: problem };

  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };

  let client;
  try {
    client = await connectToRouter(router, 20000);
  } catch (err) {
    return {
      error: `Routeur injoignable : ${err instanceof Error ? err.message : "erreur"}. S'il redémarre encore après l'auto-setup, réessayez dans une minute.`,
    };
  }
  try {
    const [admin] = await client.talk(["/user/print", `?name=${ADMIN}`]);
    if (!admin?.[".id"]) return { error: "Compte « admin » introuvable sur le routeur (renommé ?)." };
    await client.talk(["/user/set", `=.id=${admin[".id"]}`, `=password=${password}`]);
  } catch (err) {
    return { error: `Le routeur a refusé : ${err instanceof Error ? err.message : "erreur"}.` };
  } finally {
    client.close();
  }

  const encrypted = encryptSecret(password);
  await db
    .update(routers)
    .set({
      adminPasswordEncrypted: encrypted,
      adminPasswordChangedAt: new Date(),
      ...(router.username === ADMIN ? { passwordEncrypted: encrypted } : {}),
    })
    .where(eq(routers.id, routerId));
  return { success: true as const };
}
