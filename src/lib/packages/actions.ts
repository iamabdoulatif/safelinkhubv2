"use server";

import { revalidatePath } from "next/cache";
import { dataCapLabel } from "@/lib/mikrotik/voucher-data-cap";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { packages, routers } from "@/lib/db/schema";
import { requireAdminSession, requireCapability } from "@/lib/auth/session";
import { denyPackageForSession, scopeRoutersClause } from "@/lib/org/member-sites";

/** Forfaits actifs de l'organisation — utilisé par l'auto-setup routeur
 * pour pré-remplir les profils voucher sans les ressaisir à la main.
 *
 * Scopé au routeur (mêmes règles strictes que le portail captif) : si un
 * routerId est fourni et que ce routeur a ≥1 forfait rattaché, on ne renvoie
 * que ceux-là ; sinon on retombe sur les forfaits legacy globaux (routerId
 * null). Sans routerId (appelant historique) : tous les forfaits de l'org. */
export async function listActivePackages(routerId?: string) {
  const session = await requireCapability("packages");
  if (!session) return [];
  const db = getDb();
  const columns = {
    id: packages.id,
    name: packages.name,
    priceCents: packages.priceCents,
    durationValue: packages.durationValue,
    durationUnit: packages.durationUnit,
  } as const;
  if (!routerId) {
    return db
      .select(columns)
      .from(packages)
      .where(and(eq(packages.orgId, session.orgId), eq(packages.active, true)));
  }
  const scoped = await db
    .select(columns)
    .from(packages)
    .where(
      and(
        eq(packages.orgId, session.orgId),
        eq(packages.active, true),
        eq(packages.routerId, routerId),
      ),
    );
  if (scoped.length > 0) return scoped;
  return db
    .select(columns)
    .from(packages)
    .where(
      and(
        eq(packages.orgId, session.orgId),
        eq(packages.active, true),
        isNull(packages.routerId),
      ),
    );
}

/** Routeurs de l'org (id + nom) — alimente le sélecteur de zone du modal de
 * création de forfait pour rattacher un forfait à un MikroTik précis. */
export async function listOrgRouters() {
  const session = await requireAdminSession();
  if (!session) return [];
  const db = getDb();
  return db
    .select({ id: routers.id, name: routers.name })
    .from(routers)
    .where(eq(routers.orgId, session.orgId))
    .orderBy(asc(routers.name));
}

export async function createPackage(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("packages");
  if (!session) return { error: "Votre rôle ne permet pas de gérer les forfaits." };

  const name = String(formData.get("name") ?? "").trim();
  // Zone WiFi : forfait rattaché à un MikroTik précis, ou "" = global (routerId
  // null, visible sur tous les routeurs sans forfait propre).
  const routerIdRaw = String(formData.get("routerId") ?? "").trim();
  const durationValue = Number(formData.get("durationValue") ?? 0);
  const durationUnit = String(formData.get("durationUnit") ?? "Hours");
  const uploadMbps = Number(formData.get("uploadMbps") ?? 5);
  const downloadMbps = Number(formData.get("downloadMbps") ?? 5);
  // Plafond de volume, en Mo. Vide = illimité (comportement historique).
  const dataCapRaw = String(formData.get("dataCapMb") ?? "").replace(/\s/g, "");
  const dataCapMb = dataCapRaw === "" ? null : Number(dataCapRaw);
  const price = Number(formData.get("price") ?? 0);
  const billingStartsOn = String(
    formData.get("billingStartsOn") ?? "Upon First Use",
  );

  if (!name || !Number.isFinite(durationValue) || durationValue <= 0) {
    return { error: "Package name and duration are required." };
  }
  if (
    !Number.isFinite(uploadMbps) ||
    uploadMbps <= 0 ||
    !Number.isFinite(downloadMbps) ||
    downloadMbps <= 0
  ) {
    return { error: "Bandwidth values must be positive numbers." };
  }
  if (!Number.isFinite(price) || price < 500) {
    return { error: "Minimum price: XOF 500" };
  }
  if (dataCapMb !== null && (!Number.isSafeInteger(dataCapMb) || dataCapMb < 0)) {
    return { error: "Le plafond de données doit être un entier de Mo, ou vide." };
  }

  const db = getDb();

  // Rattachement à un routeur : n'accepte qu'un MikroTik de l'org (sinon global).
  let routerId: string | null = null;
  if (routerIdRaw) {
    const [router] = await db
      .select({ id: routers.id })
      .from(routers)
      .where(and(eq(routers.id, routerIdRaw), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
      .limit(1);
    if (!router) return { error: "Routeur invalide." };
    routerId = router.id;
  } else if (await denyPackageForSession(null, session)) {
    return { error: "Choisissez un routeur de vos sites : un forfait global vaut pour tout le parc." };
  }

  await db.insert(packages).values({
    orgId: session.orgId,
    routerId,
    name,
    priceCents: price,
    durationValue,
    durationUnit,
    uploadMbps,
    downloadMbps,
    dataCapMb: dataCapMb && dataCapMb > 0 ? dataCapMb : null,
    billingStartsOn,
  });

  revalidatePath("/admin/packages");
  return { success: true };
}

/**
 * Change le tarif d'un forfait — l'action qui manquait.
 *
 * L'application ne savait que CRÉER et DÉSACTIVER : modifier un prix imposait
 * de passer par la base. D'où des tarifs corrigés à la main, sans que le
 * routeur en sache rien.
 *
 * Le portail lit les prix en direct, donc la base suffit pour ce que paie le
 * client. Mais le profil hotspot du routeur embarque le prix dans son script,
 * et c'est lui qui écrit le journal de ventes MikHmon : on le resynchronise
 * dans le même geste, sinon la comptabilité et l'encaissement divergent.
 */
export async function updatePackagePrice(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("packages");
  if (!session) return { error: "Votre rôle ne permet pas de gérer les forfaits." };

  const packageId = String(formData.get("packageId") ?? "");
  const raw = String(formData.get("priceCents") ?? "").replace(/\s/g, "");
  const priceCents = Number(raw);
  if (!packageId) return { error: "Forfait introuvable." };
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(priceCents)) {
    return { error: "Indiquez un tarif entier en XOF (0 ou plus)." };
  }

  const db = getDb();
  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, packageId), eq(packages.orgId, session.orgId)))
    .limit(1);
  if (!pkg) return { error: "Forfait introuvable." };
  if (await denyPackageForSession(pkg.routerId, session)) {
    return { error: "Ce forfait dépasse les sites qui vous sont attribués." };
  }
  if (pkg.priceCents === priceCents) {
    return { success: true, summary: `Tarif déjà à ${priceCents.toLocaleString("fr-FR")} F.` };
  }

  await db.update(packages).set({ priceCents }).where(eq(packages.id, packageId));
  revalidatePath("/admin/packages");
  revalidatePath("/admin/settings/router-setup");
  revalidatePath("/admin/settings/captive-templates");

  // Resynchronisation du routeur : best-effort et NOMMÉE. Un routeur
  // injoignable ne doit pas annuler le changement de tarif — mais l'opérateur
  // doit savoir que son journal MikHmon reste sur l'ancien prix.
  if (!pkg.routerId) {
    return {
      success: true,
      summary:
        `Tarif porté à ${priceCents.toLocaleString("fr-FR")} F. Forfait non rattaché à un ` +
        "routeur : aucun profil à resynchroniser.",
    };
  }

  const [router] = await db
    .select()
    .from(routers)
    .where(and(eq(routers.id, pkg.routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router) {
    return { success: true, summary: `Tarif porté à ${priceCents.toLocaleString("fr-FR")} F.` };
  }

  const { connectToRouter } = await import("@/lib/mikrotik/router-sync");
  const { syncProfilePriceOnRouter } = await import("./price-sync");
  try {
    const client = await connectToRouter(router, 20000);
    try {
      const sync = await syncProfilePriceOnRouter(client, {
        profileName: pkg.name,
        durationValue: pkg.durationValue,
        durationUnit: pkg.durationUnit,
        priceCents,
        uploadMbps: pkg.uploadMbps,
        downloadMbps: pkg.downloadMbps,
        routerId: router.id,
      });
      const profilePart = sync.updated
        ? `profil « ${pkg.name} » resynchronisé` + (sync.keptRoamingHook ? " (roaming préservé)" : "")
        : `profil non resynchronisé (${sync.reason})`;

      // La page du portail INSTALLÉE sur le routeur est un instantané. Celles
      // posées avant l'arrivée des prix en direct affichent donc encore
      // l'ancien tarif, même après correction en base — c'est ce qu'un client
      // de HSPT-NAMOIN voyait : 2 000 F sur son téléphone, 2 500 F dans le
      // SaaS. On la ré-envoie, elle repartira avec le script qui lit les prix
      // en direct.
      // Même règle que la page Portail captif (router-portal.ts) : avant, seul
      // `captiveTemplateId` comptait, absent sur la plupart des routeurs
      // configurés avant son suivi — et leur portail gardait l'ancien tarif.
      const { resolveRouterPortal } = await import("@/lib/captive-templates/router-portal");
      const portal = await resolveRouterPortal(session.orgId, router.id);
      const portalPart = portal
        ? await (async () => {
            const { installTemplateOnRouter } = await import("@/lib/captive-templates/actions");
            const res = await installTemplateOnRouter(router.id, portal.template.id);
            return "error" in res ? `portail NON mis à jour (${res.error})` : "portail mis à jour sur le routeur";
          })()
        : "aucun portail SafeLinkHub connu sur ce routeur";

      return {
        success: true,
        summary: `Tarif porté à ${priceCents.toLocaleString("fr-FR")} F — ${profilePart}, ${portalPart}.`,
      };
    } finally {
      client.close();
    }
  } catch (err) {
    return {
      success: true,
      summary:
        `Tarif porté à ${priceCents.toLocaleString("fr-FR")} F, mais ${router.name} est ` +
        `injoignable : son journal MikHmon gardera l'ancien prix jusqu'à une resynchronisation ` +
        `(${err instanceof Error ? err.message : "erreur inconnue"}).`,
    };
  }
}

/** Ajoute à la plateforme les forfaits créés dans MikHmon sur ce routeur. */
export async function importRouterPlans(routerId: string): Promise<{ error: string } | { names: string[] }> {
  const session = await requireCapability("packages");
  if (!session) return { error: "Votre rôle ne permet pas de gérer les forfaits." };
  const [router] = await getDb()
    .select()
    .from(routers)
    .where(and(eq(routers.id, routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router) return { error: "Routeur introuvable." };

  const { connectToRouter } = await import("@/lib/mikrotik/router-sync");
  const { importRouterHotspotPlans } = await import("@/lib/mikrotik/hotspot-profile-import");
  try {
    const client = await connectToRouter(router, 20000);
    try {
      const { imported } = await importRouterHotspotPlans(client, router.id, router.orgId, 30000, { force: true });
      revalidatePath("/admin/packages");
      return { names: imported.map((p) => `${p.name} (${p.priceCents.toLocaleString("fr-FR")} F)`) };
    } finally {
      client.close();
    }
  } catch (err) {
    console.error("[forfaits] reprise MikHmon échouée", router.id, err);
    return { error: "Le routeur ne répond pas. Vérifiez qu'il est en ligne, puis réessayez." };
  }
}

export async function togglePackageStatus(packageId: string) {
  const session = await requireCapability("packages");
  if (!session) return;

  const db = getDb();
  const [pkg] = await db
    .select({ active: packages.active, orgId: packages.orgId, routerId: packages.routerId })
    .from(packages)
    .where(eq(packages.id, packageId))
    .limit(1);

  if (!pkg || pkg.orgId !== session.orgId) return;
  if (await denyPackageForSession(pkg.routerId, session)) return;

  await db
    .update(packages)
    .set({ active: !pkg.active })
    .where(eq(packages.id, packageId));

  revalidatePath("/admin/packages");
}

/**
 * Change le plafond de données d'un forfait.
 *
 * Contrairement au tarif, RIEN n'est à resynchroniser sur le routeur : le
 * plafond n'est pas porté par le profil hotspot (RouterOS ne sait pas le faire
 * à ce niveau) mais posé sur CHAQUE compte à sa création. Le nouveau plafond
 * vaut donc pour les tickets à venir ; ceux déjà vendus gardent le leur, ce qui
 * est la seule lecture honnête d'un ticket déjà payé.
 */
export async function updatePackageDataCap(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("packages");
  if (!session) return { error: "Votre rôle ne permet pas de gérer les forfaits." };

  const packageId = String(formData.get("packageId") ?? "");
  if (!packageId) return { error: "Forfait introuvable." };

  // Vide = pas de plafond. On stocke null plutôt que 0 : « aucune règle » et
  // « une règle qui vaut zéro » ne se lisent pas pareil dans la base.
  const raw = String(formData.get("dataCapMb") ?? "").replace(/\s/g, "");
  let dataCapMb: number | null = null;
  if (raw !== "") {
    if (!/^\d+$/.test(raw)) return { error: "Indiquez un plafond entier en Mo, ou laissez vide." };
    const n = Number(raw);
    if (!Number.isSafeInteger(n)) return { error: "Plafond hors limites." };
    dataCapMb = n > 0 ? n : null;
  }

  const db = getDb();
  const [pkg] = await db
    .select({ id: packages.id, dataCapMb: packages.dataCapMb, routerId: packages.routerId })
    .from(packages)
    .where(and(eq(packages.id, packageId), eq(packages.orgId, session.orgId)))
    .limit(1);
  if (!pkg) return { error: "Forfait introuvable." };
  if (await denyPackageForSession(pkg.routerId, session)) {
    return { error: "Ce forfait dépasse les sites qui vous sont attribués." };
  }

  await db.update(packages).set({ dataCapMb }).where(eq(packages.id, packageId));
  revalidatePath("/admin/packages");

  const porte = dataCapMb
    ? `Plafond porté à ${dataCapLabel(dataCapMb)} pour les prochains tickets`
    : "Plafond retiré : les prochains tickets sont sans limite de volume";

  // La page du portail INSTALLÉE sur le routeur est un instantané, et elle
  // annonce le volume du forfait. La laisser en l'état ferait promettre
  // « Illimité » à un client dont le ticket s'arrête à 3 Go — le mensonge est
  // pire que l'absence de mention. Même geste que pour le tarif.
  if (!pkg.routerId) {
    return { success: true, summary: `${porte}. Forfait non rattaché à un routeur : aucun portail à réinstaller.` };
  }
  const [router] = await db
    .select({ id: routers.id, name: routers.name, captiveTemplateId: routers.captiveTemplateId })
    .from(routers)
    .where(and(eq(routers.id, pkg.routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router?.captiveTemplateId) {
    return { success: true, summary: `${porte}. Aucun portail rattaché à ce routeur.` };
  }
  try {
    const { installTemplateOnRouter } = await import("@/lib/captive-templates/actions");
    const res = await installTemplateOnRouter(router.id, router.captiveTemplateId);
    return {
      success: true,
      summary:
        "error" in res
          ? `${porte}, mais le portail de ${router.name} n'a PAS été réinstallé (${res.error}) : il annonce encore l'ancien volume.`
          : `${porte}, portail de ${router.name} réinstallé.`,
    };
  } catch (e) {
    return {
      success: true,
      summary:
        `${porte}, mais le portail de ${router.name} n'a PAS été réinstallé ` +
        `(${e instanceof Error ? e.message : "erreur inconnue"}) : il annonce encore l'ancien volume.`,
    };
  }
}
