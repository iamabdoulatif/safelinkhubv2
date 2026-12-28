import type { HotspotStackOptions } from "./container-setup";
import type { DetectedRouter } from "./device-detect";
import type { DualWanForm } from "./dualwan-defaults";
import type { AutoSetupOffer } from "@/lib/billing/auto-setup-gate-config";
import { mikhmonModel, type MikhmonModel } from "./mikhmon-models";
import type { VoucherProfile } from "./voucher-profiles";

/**
 * Réglages saisis à l'étape 3 de l'auto-setup. Module pur : l'écran et le
 * serveur en tirent la MÊME installation, que l'utilisateur soit là ou non.
 */
export type AutoSetupSnapshot = {
  /** Offre choisie à l'écran ; celle qui fait foi est sur l'autorisation payée. */
  offer?: AutoSetupOffer;
  hotspotName?: string;
  ssid?: string;
  dnsName?: string;
  hasUsbStorage?: boolean;
  formatUsb?: boolean;
  /** Clé que l'utilisateur a accepté d'effacer : l'accord ne vaut que pour elle. */
  usbToErase?: { slot: string; fs: string } | null;
  skipMikhmon?: boolean;
  mikhmonModel?: MikhmonModel;
  installCaptivePortal?: boolean;
  adminPortalUser?: string;
  adminPortalPassword?: string;
  selectedTemplateId?: string;
  selectedTemplateName?: string | null;
  customProfiles?: VoucherProfile[];
  customProfileMeta?: {
    name: string;
    priceCents: number;
    durationValue: number;
    durationUnit: string;
    uploadMbps?: number;
    downloadMbps?: number;
  }[];
  portalSupportWhatsapp?: string;
  portalSupportPhone?: string;
  portalVendors?: { name: string; location: string; phone: string }[];
  internetProvider?: string;
  wanMode?: "uni" | "dual";
  starlinkCas?: DualWanForm["cas"];
  /** Installation déjà lancée avec ces réglages : un rechargement la suit au
   * lieu d'en relancer une. L'étape 3 réécrit l'instantané sans ce champ. */
  jobId?: string;
  /** Clic sur « Lancer » : distingue une relance voulue d'une page rechargée. */
  confirmedAt?: number;
};

/** Bien au-delà d'une vraie saisie ; coupe un envoi abusif. */
export const MAX_SETUP_CHARS = 200_000;

/** Réglages venus du navigateur ou de la base ; null s'ils ne permettent pas d'installer. */
export function parseSetupSnapshot(raw: string | null | undefined): AutoSetupSnapshot | null {
  if (!raw || raw.length > MAX_SETUP_CHARS) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const s = value as Record<string, unknown>;
  if (typeof s.hotspotName !== "string" || !s.hotspotName.trim()) return null;
  for (const key of ["ssid", "dnsName", "adminPortalUser", "adminPortalPassword", "portalSupportWhatsapp", "portalSupportPhone"]) {
    if (s[key] != null && typeof s[key] !== "string") return null;
  }
  for (const key of ["customProfiles", "customProfileMeta", "portalVendors"]) {
    if (s[key] != null && !Array.isArray(s[key])) return null;
  }
  return s as AutoSetupSnapshot;
}

/** Les réglages deviennent une installation, selon le matériel réellement présent. */
export function setupOptions(
  s: AutoSetupSnapshot,
  network: { hotspotAddress: string; hotspotPrefixBits: number; serverName?: string | null },
  device: DetectedRouter | null,
): HotspotStackOptions {
  const mikhmonIncluded = (device?.supportsContainers ?? true) && !s.skipMikhmon;
  const installCaptivePortal = s.installCaptivePortal !== false;
  return {
    hotspotAddress: network.hotspotAddress,
    hotspotPrefixBits: network.hotspotPrefixBits,
    hotspotName: s.hotspotName ?? "",
    dnsName: s.dnsName ?? "",
    ssid: (device?.hasWifi ?? true) ? s.ssid?.trim() || undefined : undefined,
    defaultHotspotUsers: s.adminPortalUser?.trim()
      ? [{ name: s.adminPortalUser.trim(), password: s.adminPortalPassword?.trim() || undefined }]
      : [],
    mikhmonModel: mikhmonIncluded ? mikhmonModel(s.mikhmonModel).id : undefined,
    hasUsbStorage: s.hasUsbStorage ?? false,
    formatUsb: s.formatUsb === true,
    hasLargeOnboardStorage: device?.hasLargeOnboardStorage ?? false,
    hasEmmcStorage: device?.hasEmmcStorage ?? false,
    routerSupportsContainers: device?.supportsContainers,
    supportsContainers: mikhmonIncluded,
    reboot: true,
    voucherProfiles: s.customProfiles ?? [],
    packagesToSync: s.customProfileMeta ?? [],
    portalSupportWhatsapp: s.portalSupportWhatsapp?.trim() ?? "",
    portalSupportPhone: s.portalSupportPhone?.trim() ?? "",
    portalVendors: s.portalVendors ?? [],
    installCaptivePortal,
    captiveTemplateId: installCaptivePortal ? (s.selectedTemplateId ?? undefined) : undefined,
    serverName: network.serverName ?? undefined,
  };
}

/**
 * Installation lancée plus tard, sans l'utilisateur : l'effacement d'une clé
 * n'est repris que si c'est encore la clé montrée à l'accord, et MikHmon que
 * s'il a été payé.
 */
export function unattendedOptions(
  s: AutoSetupSnapshot,
  network: Parameters<typeof setupOptions>[1],
  device: DetectedRouter,
  paidForContainers: boolean,
): HotspotStackOptions {
  const now = device.usbToErase;
  const sameKey = !!now && !!s.usbToErase && now.slot === s.usbToErase.slot && now.fs === s.usbToErase.fs;
  return setupOptions(
    { ...s, formatUsb: s.formatUsb === true && sameKey, skipMikhmon: s.skipMikhmon || !paidForContainers },
    network,
    device,
  );
}

export type InstallStatus =
  | "queued" | "starting" | "waiting_router" | "installing" | "dualwan" | "completed" | "failed" | "duplicate";

/** État montré à l'écran, déduit de ce qui est enregistré. */
export type SetupState =
  | "awaiting_payment" | "awaiting_admin" | "rejected"
  | "queued" | "waiting_router" | "installing" | "verifying" | "completed" | "failed";

export function setupState(row: {
  status: string;
  paymentReference: string | null;
  installStatus: string | null;
  consumedAt: Date | null;
}): SetupState | null {
  if (!row.installStatus || row.installStatus === "duplicate") return null;
  if (row.status === "rejected") return "rejected";
  if (row.status !== "approved") return row.paymentReference ? "awaiting_payment" : "awaiting_admin";
  switch (row.installStatus as InstallStatus) {
    case "installing": return "installing";
    case "dualwan": return "verifying";
    case "completed": return "completed";
    case "failed": return "failed";
    case "waiting_router": return row.consumedAt ? "completed" : "waiting_router";
    default: return row.consumedAt ? "completed" : "queued";
  }
}

/** Mises à jour RouterOS et redémarrages du serveur : on reprend, sans boucler. */
export const MAX_INSTALL_ATTEMPTS = 3;

export type NextStep =
  | { status: "installing" }
  | { status: "completed" | "dualwan" }
  | { status: "failed"; error: string }
  | { status: "waiting_router"; delayMs: number; error: string | null };

export type JobView = { status: string; error: string | null; result: { success?: boolean; error?: string; firmwareUpdating?: boolean; interrupted?: boolean } | null };

/** Suite à donner à une installation lancée par le serveur, d'après sa tâche. */
export function nextInstallStep(job: JobView | null, stale: boolean, attempts: number, wantsDualWan: boolean): NextStep {
  if (job?.status === "running" && !stale) return { status: "installing" };
  const r = job?.result;
  if (job?.status !== "running" && r?.success) return { status: wantsDualWan ? "dualwan" : "completed" };
  const error = r?.error ?? job?.error ?? null;
  // Rien n'a encore été touché sur le routeur : attendre son retour ne compte pas.
  if (error?.startsWith("Le routeur ne répond pas")) return { status: "waiting_router", delayMs: 5 * 60_000, error };
  const resumable = !job || job.status === "running" || r?.firmwareUpdating || r?.interrupted;
  if (resumable && attempts < MAX_INSTALL_ATTEMPTS) return { status: "waiting_router", delayMs: 3 * 60_000, error: null };
  return { status: "failed", error: error ?? "L'installation s'est interrompue plusieurs fois." };
}
