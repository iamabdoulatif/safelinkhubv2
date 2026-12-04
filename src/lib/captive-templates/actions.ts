"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ensureDefaultPortals } from "./default-portals";
import { bridges, captiveTemplates, routers, organizations } from "@/lib/db/schema";
import { portailAReposer } from "./portail-a-reposer";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { getAppUrl } from "@/lib/net/app-url";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import { getRouterPrimarySsid, uploadCaptiveTemplatePackage } from "@/lib/mikrotik/captive-template-upload";
import {
  importRouterHotspotPlans,
  type ImportedHotspotPlan,
} from "@/lib/mikrotik/hotspot-profile-import";
import { ensureWalledGarden } from "@/lib/mikrotik/walled-garden";
import { getOrgWalledGardenDisabledHosts } from "@/lib/mikrotik/walled-garden-config";
import { HOTSPOT_BRIDGE_NAME } from "@/lib/mikrotik/constants";
import {
  autoParameterizePortalFiles,
  PORTAL_ALLOWED_EXTENSIONS,
  type PackageFile,
  type PackageVendor,
} from "./package-files";

export type CaptiveTemplateInput = {
  name: string;
  logoUrl: string;
  backgroundUrl: string;
  primaryColor: string;
  backgroundColor: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  voucherFieldLabel: string;
  termsText: string;
  footerText: string;
  mobileMoneyEnabled: boolean;
};

function readInput(formData: FormData): CaptiveTemplateInput {
  const get = (key: string) => String(formData.get(key) ?? "").trim();
  return {
    name: get("name"),
    logoUrl: get("logoUrl"),
    backgroundUrl: get("backgroundUrl"),
    primaryColor: get("primaryColor") || "#0f172a",
    backgroundColor: get("backgroundColor") || "#f8fafc",
    title: get("title"),
    subtitle: get("subtitle"),
    buttonLabel: get("buttonLabel"),
    voucherFieldLabel: get("voucherFieldLabel"),
    termsText: get("termsText"),
    footerText: get("footerText"),
    mobileMoneyEnabled: formData.get("mobileMoneyEnabled") === "on",
  };
}

export async function listCaptiveTemplates() {
  const session = await getSession();
  if (!session) return [];

  // Les trois portails livrés d'office sont semés ici, au point de passage
  // unique : cette liste alimente à la fois la page des modèles et l'assistant
  // d'auto-setup. Idempotent, et sans migration pour les comptes existants.
  await ensureDefaultPortals(session.orgId).catch(() => {});

  const db = getDb();
  const rows = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.orgId, session.orgId));

  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function createCaptiveTemplate(_prevState: unknown, formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const input = readInput(formData);
  if (!input.name) return { error: "Le nom du modèle est requis." };

  const db = getDb();
  const existing = await db
    .select({ id: captiveTemplates.id })
    .from(captiveTemplates)
    .where(eq(captiveTemplates.orgId, session.orgId));

  const [row] = await db
    .insert(captiveTemplates)
    .values({
      orgId: session.orgId,
      isDefault: existing.length === 0,
      ...input,
      logoUrl: input.logoUrl || null,
      backgroundUrl: input.backgroundUrl || null,
      title: input.title || "Bienvenue sur le réseau Wi-Fi",
      subtitle: input.subtitle || "Entrez votre code d'accès pour vous connecter.",
      buttonLabel: input.buttonLabel || "Se connecter",
      voucherFieldLabel: input.voucherFieldLabel || "Code d'accès",
      termsText: input.termsText || null,
      footerText: input.footerText || null,
    })
    .returning();

  revalidatePath("/admin/settings/captive-templates");
  return { success: true, id: row.id };
}

/**
 * Imports a bundled multi-file hotspot portal as a "package" template for
 * the current org, so it shows up in /admin/settings/captive-templates
 * next to the parametric ones and can be assigned to any bridge —
 * assigning it is what triggers the actual upload to the router (see
 * assignTemplateToBridge).
 *
 * Re-importing used to always INSERT a new row with whatever files were
 * on disk at that moment — every click created another byte-different
 * duplicate (each capturing a different snapshot of css/js as those
 * files got edited over time). Refreshes the org's existing row with
 * this name in place instead of piling up copies; only inserts when none
 * exists yet.
 */
async function importBundledPackage(name: string, files: PackageFile[]) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existingBundled] = await db
    .select({ id: captiveTemplates.id })
    .from(captiveTemplates)
    .where(
      and(
        eq(captiveTemplates.orgId, session.orgId),
        eq(captiveTemplates.name, name),
        eq(captiveTemplates.templateType, "package"),
      ),
    )
    .limit(1);

  if (existingBundled) {
    await db
      .update(captiveTemplates)
      .set({ packageFiles: files, updatedAt: new Date() })
      .where(eq(captiveTemplates.id, existingBundled.id));
    revalidatePath("/admin/settings/captive-templates");
    return { success: true, id: existingBundled.id };
  }

  const [anyExisting] = await db
    .select({ id: captiveTemplates.id })
    .from(captiveTemplates)
    .where(eq(captiveTemplates.orgId, session.orgId))
    .limit(1);

  const [row] = await db
    .insert(captiveTemplates)
    .values({
      orgId: session.orgId,
      name,
      isDefault: !anyExisting,
      templateType: "package",
      packageFiles: files,
    })
    .returning();

  revalidatePath("/admin/settings/captive-templates");
  return { success: true, id: row.id };
}

export async function importSafelinkhubDefaultPackage() {
  const { loadSafelinkhubDefaultPackage } = await import("./package-files");
  return importBundledPackage("hotspot-sfh1", loadSafelinkhubDefaultPackage());
}

// Guards for operator-uploaded portals: enough headroom for a full
// multi-page portal with images/fonts, small enough to keep the jsonb row
// and the Server Action payload reasonable.
const PORTAL_MAX_FILES = 80;
const PORTAL_MAX_TOTAL_BYTES = 6 * 1024 * 1024;

/**
 * Imports an operator-uploaded portal folder (login.html + css/js/img) as
 * a "package" template, after validating paths/extensions/size and
 * running the import-time auto-parameterization (SSID, forfaits, prix,
 * téléphone — see autoParameterizePortalFiles). The imported portal then
 * behaves exactly like the bundled ones: choisissable dans l'auto-setup,
 * assignable à un bridge, rendu avec les Forfaits actifs de l'org au
 * moment de l'installation sur le routeur.
 */
export async function importCustomPackageTemplate(payload: {
  name: string;
  files: PackageFile[];
}) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const name = payload.name.trim();
  if (!name) return { error: "Le nom du portail est requis." };
  if (!Array.isArray(payload.files) || payload.files.length === 0) {
    return { error: "Aucun fichier reçu — sélectionnez le dossier du portail." };
  }
  if (payload.files.length > PORTAL_MAX_FILES) {
    return { error: `Trop de fichiers (${payload.files.length}) — maximum ${PORTAL_MAX_FILES}.` };
  }

  let totalBytes = 0;
  const seenPaths = new Set<string>();
  for (const file of payload.files) {
    const filePath = String(file.path ?? "").replaceAll("\\", "/");
    if (
      !filePath ||
      filePath.startsWith("/") ||
      filePath.split("/").some((segment) => !segment || segment === ".." || segment.startsWith("."))
    ) {
      return { error: `Chemin de fichier invalide : "${file.path}".` };
    }
    if (seenPaths.has(filePath)) {
      return { error: `Fichier en double dans le dossier : "${filePath}".` };
    }
    seenPaths.add(filePath);
    const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
    if (!PORTAL_ALLOWED_EXTENSIONS.has(ext)) {
      return {
        error: `Extension non autorisée : "${filePath}". Autorisées : ${[...PORTAL_ALLOWED_EXTENSIONS].join(", ")}.`,
      };
    }
    if (file.encoding !== "utf8" && file.encoding !== "base64") {
      return { error: `Encodage invalide pour "${filePath}".` };
    }
    totalBytes +=
      file.encoding === "base64"
        ? Math.floor((file.content.length * 3) / 4)
        : Buffer.byteLength(file.content, "utf8");
  }
  if (totalBytes > PORTAL_MAX_TOTAL_BYTES) {
    return {
      error: `Portail trop volumineux (${(totalBytes / (1024 * 1024)).toFixed(1)} Mo) — maximum ${PORTAL_MAX_TOTAL_BYTES / (1024 * 1024)} Mo. Compressez les images.`,
    };
  }
  if (!seenPaths.has("login.html")) {
    return {
      error:
        "Le dossier doit contenir un login.html à sa racine — c'est la page que RouterOS sert aux clients du hotspot.",
    };
  }

  const normalized = payload.files.map((f) => ({
    path: String(f.path).replaceAll("\\", "/"),
    content: f.content,
    encoding: f.encoding,
  }));
  const { files, substitutions } = autoParameterizePortalFiles(normalized);

  const result = await importBundledPackage(name, files);
  if ("error" in result && result.error) return result;
  return { ...result, substitutions };
}

export async function importYahyaWifiPackage() {
  // Second bundled portal choice (the SafeLink Africa / Yahya design),
  // named "hotspot-sfh2" to sit alongside the SafeLinkHub "hotspot-sfh1"
  // in the operator's portal list.
  const { loadYahyaWifiPackage } = await import("./package-files");
  return importBundledPackage("hotspot-sfh2", loadYahyaWifiPackage());
}

export async function importSafelinkBarakaPackage() {
  // Third bundled portal choice (SafeLink Baraka — déjà le portail par défaut
  // de l'auto-setup), nommé "hotspot-sfh3" pour l'aligner sur sfh1/sfh2 dans
  // la liste des modèles.
  const { loadSafelinkBarakaPackage } = await import("./package-files");
  return importBundledPackage("hotspot-sfh3", loadSafelinkBarakaPackage());
}

export async function updateCaptiveTemplate(
  templateId: string,
  _prevState: unknown,
  formData: FormData,
) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existing] = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!existing || existing.orgId !== session.orgId) {
    return { error: "Modèle introuvable." };
  }

  const input = readInput(formData);
  if (!input.name) return { error: "Le nom du modèle est requis." };

  await db
    .update(captiveTemplates)
    .set({
      ...input,
      logoUrl: input.logoUrl || null,
      backgroundUrl: input.backgroundUrl || null,
      termsText: input.termsText || null,
      footerText: input.footerText || null,
      updatedAt: new Date(),
    })
    .where(eq(captiveTemplates.id, templateId));

  revalidatePath("/admin/settings/captive-templates");
  return { success: true };
}

/**
 * Updates the configurable support contact + vendor list for a "package"
 * template — these get substituted into the {{SUPPORT_LINKS_HTML}} /
 * {{VENDORS_HTML}} placeholders at fetch time (see package-files.ts),
 * rather than being hardcoded in the bundled portal files.
 */
// Plafond du bandeau stocké (data: URL). ~500k caractères ≈ 375 Ko d'image : le
// portail est servi HORS LIGNE depuis le routeur et cette chaîne est injectée
// dans login.html à chaque chargement — on garde l'image légère. L'éditeur
// redimensionne côté client, ce plafond n'est qu'un garde-fou.
const PORTAL_BANNER_MAX_CHARS = 500_000;

export async function updatePackageTemplateBranding(
  templateId: string,
  branding: {
    supportWhatsapp: string;
    supportPhone: string;
    vendors: PackageVendor[];
    backgroundImage?: string | null;
    accountLogin?: boolean;
    accountLoginTitle?: string | null;
  },
) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existing] = await db
    .select({ id: captiveTemplates.id, orgId: captiveTemplates.orgId, templateType: captiveTemplates.templateType })
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!existing || existing.orgId !== session.orgId) {
    return { error: "Modèle introuvable." };
  }
  if (existing.templateType !== "package") {
    return { error: "Ce modèle n'est pas un portail multi-fichiers." };
  }

  const vendors = branding.vendors.filter((v) => v.name.trim() && v.phone.trim());

  // Bandeau perso : data: URL d'image uniquement (ou vide pour retirer), bornée.
  let backgroundImage: string | null = null;
  if (branding.backgroundImage) {
    const img = branding.backgroundImage.trim();
    if (!/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(img)) {
      return { error: "Image de fond invalide (formats image uniquement)." };
    }
    if (img.length > PORTAL_BANNER_MAX_CHARS) {
      return { error: "Image de fond trop lourde — choisissez une image plus légère." };
    }
    backgroundImage = img;
  }

  await db
    .update(captiveTemplates)
    .set({
      packageSupportWhatsapp: branding.supportWhatsapp.trim() || null,
      packageSupportPhone: branding.supportPhone.trim() || null,
      packageVendors: vendors,
      packageBackgroundImage: backgroundImage,
      packageAccountLogin: Boolean(branding.accountLogin),
      packageAccountLoginTitle: branding.accountLoginTitle?.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(captiveTemplates.id, templateId));

  revalidatePath("/admin/settings/captive-templates");
  return { success: true };
}

/**
 * Contacts affichés par le portail d'UN routeur (WhatsApp, téléphone,
 * vendeurs), puis ré-envoi immédiat du portail : les numéros sont écrits dans
 * les fichiers au moment de l'installation, les changer en base ne suffit pas.
 *
 * Jusqu'ici ils ne se modifiaient que dans l'assistant d'auto-setup ; ceux du
 * MODÈLE (onglet « Mes modèles ») sont ignorés dès qu'un routeur a les siens.
 */
export async function updateRouterPortalContacts(
  _prev: unknown,
  formData: FormData,
): Promise<{ error: string } | { success: true; summary: string }> {
  const session = await requireCapability("settings");
  if (!session) return { error: "Votre rôle ne permet pas de modifier le portail." };

  const routerId = String(formData.get("routerId") ?? "");
  const clean = (v: FormDataEntryValue | null) => String(v ?? "").trim().slice(0, 40);
  const supportWhatsapp = clean(formData.get("supportWhatsapp"));
  const supportPhone = clean(formData.get("supportPhone"));
  const names = formData.getAll("vendorName").map(clean);
  const places = formData.getAll("vendorLocation").map(clean);
  const phones = formData.getAll("vendorPhone").map(clean);
  const vendors: PackageVendor[] = names
    .map((name, i) => ({ name, location: places[i] ?? "", phone: phones[i] ?? "" }))
    .filter((v) => v.name && v.phone)
    .slice(0, 20);
  const bad = [supportWhatsapp, supportPhone, ...vendors.map((v) => v.phone)].find(
    (p) => p && !/^\+?[\d\s().-]{6,}$/.test(p),
  );
  if (bad) return { error: `Numéro invalide : « ${bad} ». Chiffres, espaces et + uniquement.` };

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, orgId: routers.orgId, name: routers.name })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || router.orgId !== session.orgId) return { error: "Routeur introuvable." };

  await db
    .update(routers)
    .set({ portalSupportWhatsapp: supportWhatsapp || null, portalSupportPhone: supportPhone || null, portalVendors: vendors })
    .where(eq(routers.id, router.id));
  revalidatePath("/admin/settings/captive-templates");

  const { resolveRouterPortal } = await import("./router-portal");
  const portal = await resolveRouterPortal(session.orgId, router.id);
  if (!portal) {
    return {
      success: true,
      summary: "Contacts enregistrés. Aucun portail SafeLinkHub connu sur ce routeur : installez-en un pour les afficher.",
    };
  }
  const res = await installTemplateOnRouter(router.id, portal.template.id);
  if ("error" in res) {
    return {
      success: true,
      summary: `Contacts enregistrés, mais le portail n'a pas pu être mis à jour sur ${router.name} (${res.error}). Réessayez quand il sera en ligne.`,
    };
  }
  return { success: true, summary: `Contacts enregistrés et portail mis à jour sur ${router.name}.` };
}

/** Branding portail scopé au routeur (contact support/paiement + vendeurs),
 * pour préremplir l'auto-setup. Renvoie des valeurs vides si non défini. */
export async function getRouterPortalBranding(routerId: string): Promise<{
  supportWhatsapp: string;
  supportPhone: string;
  vendors: PackageVendor[];
}> {
  const empty = { supportWhatsapp: "", supportPhone: "", vendors: [] as PackageVendor[] };
  const session = await getSession();
  if (!session) return empty;
  const db = getDb();
  const [router] = await db
    .select({
      orgId: routers.orgId,
      supportWhatsapp: routers.portalSupportWhatsapp,
      supportPhone: routers.portalSupportPhone,
      vendors: routers.portalVendors,
    })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || router.orgId !== session.orgId) return empty;
  return {
    supportWhatsapp: router.supportWhatsapp ?? "",
    supportPhone: router.supportPhone ?? "",
    vendors: Array.isArray(router.vendors) ? (router.vendors as PackageVendor[]) : [],
  };
}

export async function duplicateCaptiveTemplate(templateId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existing] = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!existing || existing.orgId !== session.orgId) {
    return { error: "Modèle introuvable." };
  }

  await db.insert(captiveTemplates).values({
    orgId: session.orgId,
    name: `${existing.name} (copie)`,
    isDefault: false,
    logoUrl: existing.logoUrl,
    backgroundUrl: existing.backgroundUrl,
    primaryColor: existing.primaryColor,
    backgroundColor: existing.backgroundColor,
    title: existing.title,
    subtitle: existing.subtitle,
    buttonLabel: existing.buttonLabel,
    voucherFieldLabel: existing.voucherFieldLabel,
    termsText: existing.termsText,
    footerText: existing.footerText,
    mobileMoneyEnabled: existing.mobileMoneyEnabled,
    templateType: existing.templateType,
    packageFiles: existing.packageFiles,
    packageSupportWhatsapp: existing.packageSupportWhatsapp,
    packageSupportPhone: existing.packageSupportPhone,
    packageVendors: existing.packageVendors,
    packageAccountLogin: existing.packageAccountLogin,
    packageAccountLoginTitle: existing.packageAccountLoginTitle,
  });

  revalidatePath("/admin/settings/captive-templates");
  return { success: true };
}

export async function setDefaultCaptiveTemplate(templateId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existing] = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!existing || existing.orgId !== session.orgId) {
    return { error: "Modèle introuvable." };
  }

  await db
    .update(captiveTemplates)
    .set({ isDefault: false })
    .where(eq(captiveTemplates.orgId, session.orgId));
  await db
    .update(captiveTemplates)
    .set({ isDefault: true })
    .where(eq(captiveTemplates.id, templateId));

  revalidatePath("/admin/settings/captive-templates");
  return { success: true };
}

export async function deleteCaptiveTemplate(templateId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [existing] = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!existing || existing.orgId !== session.orgId) {
    return { error: "Modèle introuvable." };
  }

  // Unassign from every bridge instead of refusing to delete — a deleted
  // template's bridges just fall back to whichever template is marked
  // "Par défaut" (see the page's own copy), so there's nothing left over
  // that would actually break by clearing the reference. Forcing the
  // admin to hunt down and manually unassign every bridge first (often
  // not even visible from this page) was a dead end with no obvious way
  // to ever delete a duplicate that happened to be assigned.
  await db
    .update(bridges)
    .set({ captiveTemplateId: null })
    .where(eq(bridges.captiveTemplateId, templateId));

  await db.delete(captiveTemplates).where(eq(captiveTemplates.id, templateId));

  if (existing.isDefault) {
    const [next] = await db
      .select({ id: captiveTemplates.id })
      .from(captiveTemplates)
      .where(eq(captiveTemplates.orgId, session.orgId))
      .limit(1);
    if (next) {
      await db
        .update(captiveTemplates)
        .set({ isDefault: true })
        .where(eq(captiveTemplates.id, next.id));
    }
  }

  revalidatePath("/admin/settings/captive-templates");
  return { success: true };
}

/** Fichiers courants d'un portail fourni par SafeLinkHub, null sinon. */
async function currentBundledFiles(name: string): Promise<PackageFile[] | null> {
  const bundles = await import("./package-files");
  if (name === "hotspot-sfh1") return bundles.loadSafelinkhubDefaultPackage();
  if (name === "hotspot-sfh2") return bundles.loadYahyaWifiPackage();
  if (name === "hotspot-sfh3") return bundles.loadSafelinkBarakaPackage();
  if (name === "SafeLink Baraka" || name.startsWith("SafeLink Baraka — ")) return bundles.loadSafelinkBarakaPackage();
  return null;
}

/**
 * Installe un modèle « package » sur N'IMPORTE QUEL routeur de l'org,
 * indépendamment de l'auto-setup et SANS facturation : contrairement à
 * l'assignation par bridge (qui présume le bridge géré SAFELINKHUB-BRIDGE),
 * on détecte ici le serveur hotspot réellement actif sur le routeur — qu'il
 * vienne de l'auto-setup ou d'un `/ip hotspot setup` fait à la main — et on
 * pointe son profil vers les fichiers téléversés. Seul prérequis
 * incompressible : un hotspot RouterOS existant (c'est LUI qui sert la page
 * de login ; sans hotspot, il n'y a rien à habiller) + le routeur joignable
 * (direct ou tunnel).
 */
export async function installTemplateOnRouter(
  routerId: string,
  templateId: string,
  // Quand l'appel vient d'un job de fond (restauration asynchrone), la requête
  // et son cookie de session n'existent plus : l'org est alors passée
  // explicitement, capturée à l'enrôlement du job. En usage UI normal, on la lit
  // de la session comme avant.
  opts: { orgId?: string } = {},
) {
  let orgId = opts.orgId;
  if (!orgId) {
    const session = await getSession();
    if (!session) return { error: "Not authenticated." };
    orgId = session.orgId;
  }

  const db = getDb();
  const [template] = await db
    .select()
    .from(captiveTemplates)
    .where(eq(captiveTemplates.id, templateId))
    .limit(1);
  if (!template || template.orgId !== orgId) return { error: "Modèle introuvable." };
  if (template.templateType !== "package") {
    return { error: "Ce modèle n'est pas un portail multi-fichiers (package)." };
  }
  // Portails fournis par SafeLinkHub : leurs fichiers sont COPIÉS en base à la
  // création, donc figés. On repart de la version courante à chaque
  // installation — sans quoi un correctif (numéros en dur, bloc contacts)
  // n'atteindrait jamais les routeurs déjà équipés. Le branding vit dans des
  // colonnes, pas dans ces fichiers : rien de propre au client n'est perdu.
  let files = (template.packageFiles as PackageFile[] | null) ?? [];
  const bundled = await currentBundledFiles(template.name);
  if (bundled) {
    files = bundled;
    await db
      .update(captiveTemplates)
      .set({ packageFiles: bundled, updatedAt: new Date() })
      .where(eq(captiveTemplates.id, template.id))
      .catch(() => {
        /* l'installation se fait quand même avec les fichiers à jour */
      });
  }
  if (files.length === 0) return { error: "Ce modèle ne contient aucun fichier." };

  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || router.orgId !== orgId) return { error: "Routeur introuvable." };

  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, router.orgId))
    .limit(1);
  if (!org) return { error: "Organisation introuvable." };

  const appUrl = getAppUrl();
  const fileBaseUrl = `${appUrl}/api/router/v1/${org.slug}/captive-template/${template.id}`;

  let client;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Connexion au routeur impossible : ${err.message}`
          : "Connexion au routeur impossible.",
    };
  }

  try {
    // Serveur hotspot réellement actif — AUCUNE hypothèse sur le nom du
    // bridge/serveur (routeur configuré à la main inclus). On préfère un
    // serveur non désactivé ; à défaut le premier trouvé.
    // Timeout explicite partout sur ce chemin : le défaut de talk() (8s) est
    // trop court pour un MikroTik chargé (hotspot en heure de pointe), et un
    // dépassement laisse la connexion désynchronisée — les réponses en retard
    // seraient lues comme celles de la commande suivante, donc de l'upload.
    const ROUTER_CMD_TIMEOUT_MS = 30000;
    const servers = await client
      .talk(["/ip/hotspot/print"], ROUTER_CMD_TIMEOUT_MS)
      .catch(() => [] as Record<string, string>[]);
    const server = servers.find((s) => s.disabled !== "true") ?? servers[0];
    if (!server?.profile) {
      return {
        error:
          "Aucun serveur hotspot trouvé sur ce routeur. Le portail captif est la page de connexion du hotspot RouterOS : créez d'abord un hotspot (auto-setup, ou « /ip hotspot setup » à la main), puis réinstallez le portail.",
      };
    }

    const htmlDirectory = `${String(server.name ?? "hotspot").replace(/[^a-zA-Z0-9_-]/g, "-")}-portal`;
    // html-directory ET html-directory-override : l'override PRIME quand il a
    // été posé (c'est le cas après un auto-setup) — ne régler que
    // html-directory laisserait le hotspot servir l'ancien dossier.
    // Pointer le profil vers un dossier AVANT de savoir si on saura le remplir :
    // un échec d'upload laisse alors le hotspot servir un dossier vide, donc un
    // portail cassé pour les clients qui payaient jusque-là (constaté en prod).
    // On garde l'ordre (RouterOS crée les dossiers à la volée) mais l'échec
    // n'est plus avalé : sans le dire, l'install repartait sur une connexion
    // désynchronisée et TOUS les fichiers échouaient sans raison affichée.
    await client.talk(
      [
        "/ip/hotspot/profile/set",
        `=numbers=${server.profile}`,
        `=html-directory=${htmlDirectory}`,
        `=html-directory-override=${htmlDirectory}`,
      ],
      ROUTER_CMD_TIMEOUT_MS,
    );

    const ssid = (await getRouterPrimarySsid(client, ROUTER_CMD_TIMEOUT_MS)) || router.name;

    // AVANT l'upload : les tarifs sont figés dans les fichiers au moment où le
    // routeur les télécharge (l'API rend {{PLANS_HTML}} à la volée). Rattacher
    // les forfaits après coup afficherait encore les anciens prix jusqu'à la
    // prochaine réinstallation.
    let importedPlans: ImportedHotspotPlan[] = [];
    try {
      const imported = await importRouterHotspotPlans(
        client,
        router.id,
        router.orgId,
        ROUTER_CMD_TIMEOUT_MS,
      );
      importedPlans = imported.imported;
    } catch {
      // Non bloquant : le portail s'installe quand même, il affichera les
      // forfaits legacy de l'org comme avant.
    }

    const result = await uploadCaptiveTemplatePackage(client, {
      files,
      htmlDirectory,
      fileBaseUrl,
      ssid,
      routerId: router.id,
    });

    // Walled-garden de paiement (app + rails, HTTP + HTTPS) : le checkout doit
    // être joignable depuis le portail. Best-effort, ne bloque pas l'install.
    try {
      await ensureWalledGarden(
        client,
        new URL(appUrl).host,
        await getOrgWalledGardenDisabledHosts(router.orgId),
      );
    } catch {
      // ignoré : réconcilié de toute façon au prochain health-check.
    }

    // Mémorise le portail installé SUR LE ROUTEUR. Indispensable, pas cosmétique :
    // les fichiers du portail vivent sur la flash et ne sont donc pas dans les
    // sauvegardes — cette colonne est le seul moyen de savoir quoi reposer sur un
    // rechange (voir router-backup.ts). L'écrire uniquement sur les bridges ne
    // suffisait pas : la plupart des routeurs n'ont aucun bridge suivi, si bien
    // que le portail installé n'était mémorisé nulle part.
    try {
      await db
        .update(routers)
        .set({ captiveTemplateId: template.id })
        .where(eq(routers.id, router.id));
    } catch {
      // L'installation sur le routeur a déjà réussi ; une sauvegarde ultérieure
      // signalera simplement le portail comme inconnu.
    }

    // Cohérence UI : si ce routeur a des bridges hotspot suivis, mémorise aussi
    // le modèle pour que « Assignation par bridge » reflète la réalité.
    try {
      await db
        .update(bridges)
        .set({ captiveTemplateId: template.id })
        .where(and(eq(bridges.routerId, router.id), eq(bridges.hotspotEnabled, true)));
    } catch {
      // purement cosmétique — l'installation sur le routeur a déjà réussi.
    }

    revalidatePath("/admin/settings/captive-templates");

    const plansAdopted = importedPlans.length;
    if (result.failed.length > 0) {
      return {
        success: true,
        partial: true,
        ssid,
        server: String(server.name ?? ""),
        uploaded: result.uploaded.length,
        failed: result.failed,
        plansAdopted,
      };
    }
    return {
      success: true,
      ssid,
      server: String(server.name ?? ""),
      uploaded: result.uploaded.length,
      plansAdopted,
    };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Échec de l'installation du portail : ${err.message}`
          : "Échec de l'installation du portail.",
    };
  } finally {
    client.close();
  }
}


/**
 * Repose le portail captif d'un routeur — la voie de réparation.
 *
 * POURQUOI ELLE MANQUAIT. Les fichiers du portail sont écrits dans la flash du
 * routeur, PRIX COMPRIS : ils sont rendus au moment du téléchargement, puis
 * figés. Corriger un tarif dans Forfaits ne redescend donc jamais tout seul, et
 * la seule façon de rattraper l'erreur vivait dans Réglages → Portails captifs,
 * un écran organisé par MODÈLE. Or quand un routeur affiche un mauvais prix, on
 * part du routeur, pas du modèle : la réparation était là sans être trouvable.
 *
 * Le modèle reposé est celui que le routeur porte déjà — voir portailAReposer
 * pour le refus délibéré de retomber sur le défaut quand l'assignation pointe
 * dans le vide.
 */
export async function reposerPortailRouteur(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, orgId: routers.orgId, siteId: routers.siteId, captiveTemplateId: routers.captiveTemplateId })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }

  const modeles = await db
    .select({
      id: captiveTemplates.id,
      name: captiveTemplates.name,
      isDefault: captiveTemplates.isDefault,
      templateType: captiveTemplates.templateType,
    })
    .from(captiveTemplates)
    .where(eq(captiveTemplates.orgId, router.orgId));

  const verdict = portailAReposer(router.captiveTemplateId, modeles);
  if (!verdict.ok) return { error: verdict.erreur };

  /* On réutilise l'installation existante plutôt que d'en écrire une seconde :
     c'est elle qui régénère les prix depuis la table packages. Deux chemins
     d'écriture donneraient deux portails subtilement différents. */
  const res = await installTemplateOnRouter(routerId, verdict.templateId, { orgId: router.orgId });
  if ("error" in res && res.error) return res;
  return { ...res, portail: verdict.nom, origine: verdict.origine };
}

export async function assignTemplateToBridge(bridgeId: string, templateId: string | null) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  let template: typeof captiveTemplates.$inferSelect | null = null;
  if (templateId) {
    const [row] = await db
      .select()
      .from(captiveTemplates)
      .where(eq(captiveTemplates.id, templateId))
      .limit(1);
    if (!row || row.orgId !== session.orgId) {
      return { error: "Modèle introuvable." };
    }
    template = row;
  }

  await db
    .update(bridges)
    .set({ captiveTemplateId: templateId })
    .where(eq(bridges.id, bridgeId));

  revalidatePath("/admin/settings/captive-templates");
  revalidatePath("/admin/settings/router-setup");

  if (!template || template.templateType !== "package") {
    return { success: true };
  }

  return uploadPackageTemplateToBridge(bridgeId, template);
}

/**
 * Pushes a "package" template's files to the router behind a bridge,
 * renaming the portal to the router's live WiFi SSID along the way. This
 * is the automation step: assigning a multi-file portal in the UI is
 * enough to install it, no manual WinBox/FTP upload required.
 */
async function uploadPackageTemplateToBridge(
  bridgeId: string,
  template: typeof captiveTemplates.$inferSelect,
) {
  const db = getDb();
  const [bridge] = await db.select().from(bridges).where(eq(bridges.id, bridgeId)).limit(1);
  if (!bridge) return { error: "Bridge introuvable." };

  const [router] = await db.select().from(routers).where(eq(routers.id, bridge.routerId)).limit(1);
  if (!router) return { error: "Routeur introuvable." };

  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, router.orgId))
    .limit(1);
  if (!org) return { error: "Organisation introuvable." };

  const files = (template.packageFiles as PackageFile[] | null) ?? [];
  if (files.length === 0) {
    return { error: "Ce modèle ne contient aucun fichier." };
  }

  const appUrl = getAppUrl();
  const fileBaseUrl = `${appUrl}/api/router/v1/${org.slug}/captive-template/${template.id}`;
  const htmlDirectory = `${bridge.name}-portal`;

  let client;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error: err instanceof Error ? `Connexion au routeur impossible : ${err.message}` : "Connexion au routeur impossible.",
    };
  }

  try {
    const ssid = (await getRouterPrimarySsid(client)) || bridge.name;

    // The auto-setup (container-setup.ts) never names the hotspot profile
    // "${bridge.name}-profile" — it names it after whatever hotspot name
    // the admin chose during the wizard, attached to whichever bridge
    // interface name was chosen there (default HOTSPOT_BRIDGE_NAME,
    // persisted on the router row if renamed). Setting html-directory on
    // a profile name that was never created was silently swallowed
    // (.catch), so the real, live profile's html-directory never actually
    // changed — the files below got uploaded into a folder the hotspot
    // service never reads from, and the captive portal kept showing
    // whatever it already had. Resolve the real profile name from the
    // live hotspot server first.
    const liveBridgeName = router.hotspotBridgeName?.trim() || HOTSPOT_BRIDGE_NAME;
    const [hotspotServer] = await client
      .talk(["/ip/hotspot/print", `?interface=${liveBridgeName}`])
      .catch(() => []);
    if (!hotspotServer?.profile) {
      return {
        error:
          "Aucun serveur hotspot actif trouvé sur ce routeur — lancez d'abord l'auto-setup (Configuration routeur) avant d'assigner un modèle.",
      };
    }
    await client
      .talk(["/ip/hotspot/profile/set", `=numbers=${hotspotServer.profile}`, `=html-directory=${htmlDirectory}`])
      .catch(() => {});

    const result = await uploadCaptiveTemplatePackage(client, {
      files,
      htmlDirectory,
      fileBaseUrl,
      ssid,
      routerId: router.id,
    });

    // Automatise le walled-garden de paiement : l'admin n'a pas à
    // re-bootstrapper le routeur pour que le checkout soit joignable depuis le
    // portail. Best-effort (ne bloque pas l'installation du portail).
    try {
      await ensureWalledGarden(
        client,
        new URL(appUrl).host,
        await getOrgWalledGardenDisabledHosts(router.orgId),
      );
    } catch {
      // ignoré : le walled-garden reste ajustable au prochain bootstrap.
    }

    if (result.failed.length > 0) {
      return {
        success: true,
        partial: true,
        ssid,
        uploaded: result.uploaded.length,
        failed: result.failed,
      };
    }

    return { success: true, ssid, uploaded: result.uploaded.length };
  } catch (err) {
    return {
      error: err instanceof Error ? `Échec de l'installation du portail : ${err.message}` : "Échec de l'installation du portail.",
    };
  } finally {
    client.close();
  }
}

// ── Portail depuis la PAGE DU ROUTEUR ───────────────────────────────────────
//
// La page « Portails captifs » n'installe que sur les routeurs de l'org de la
// session. Un superadmin qui dépanne un routeur CLIENT (HSPT-SATA, org d'un
// autre compte, servant le portail RouterOS d'usine) n'avait donc aucun
// chemin depuis la plateforme — seul le client pouvait cliquer. Ces deux
// actions bornent tout à l'organisation DU ROUTEUR : ses modèles, son
// installateur, ses forfaits. L'admin de l'org y a accès sur ses routeurs, le
// superadmin sur tous.

type RouterRow = typeof routers.$inferSelect;

async function routerPourPortail(
  routerId: string,
): Promise<{ error: string; router?: undefined } | { error?: undefined; router: RouterRow }> {
  const session = await getSession();
  if (!session) return { error: "Non authentifié." };
  const [router] = await getDb().select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) {
    return { error: "Routeur introuvable." };
  }
  return { router };
}

export async function listRouterPortalTemplates(routerId: string): Promise<
  | { error: string }
  | {
      success: true;
      current: { id: string; name: string } | null;
      templates: { id: string; name: string; isDefault: boolean }[];
    }
> {
  const acces = await routerPourPortail(routerId);
  if (acces.error !== undefined) return { error: acces.error };
  const { router } = acces;
  const db = getDb();
  const rows = await db
    .select({ id: captiveTemplates.id, name: captiveTemplates.name, isDefault: captiveTemplates.isDefault })
    .from(captiveTemplates)
    .where(and(eq(captiveTemplates.orgId, router.orgId), eq(captiveTemplates.templateType, "package")))
    .orderBy(captiveTemplates.name);
  const current = router.captiveTemplateId
    ? (rows.find((t) => t.id === router.captiveTemplateId) ?? null)
    : null;
  return { success: true, current, templates: rows };
}

export async function installRouterPortal(routerId: string, templateId: string) {
  const acces = await routerPourPortail(routerId);
  if (acces.error !== undefined) return { error: acces.error };
  // L'installateur est appelé avec l'org DU ROUTEUR, jamais celle de la
  // session : c'est ce qui permet au superadmin d'agir, et ce qui garantit
  // que le modèle et les forfaits importés sont ceux du client.
  const res = await installTemplateOnRouter(routerId, templateId, { orgId: acces.router.orgId });
  revalidatePath(`/admin/router/${routerId}`);
  return res;
}
