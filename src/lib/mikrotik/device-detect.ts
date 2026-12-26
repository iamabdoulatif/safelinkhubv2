"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getSession, requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { RouterOSClient } from "./client";
import { decryptSecret } from "./crypto";
import { openRouterTunnelWithRetry } from "./relay";
import {
  architectureSupportsContainers,
  findMikrotikModel,
  type Architecture,
  type MikrotikModel,
  usbToErase,
} from "./device-catalog";
import { isTunnelMethod } from "./tunnel-methods";

const KNOWN_ARCHITECTURES: readonly Architecture[] = [
  "arm",
  "arm64",
  "mipsbe",
  "mmips",
  "smips",
  "tile",
];
const DEVICE_MODE_UNLOCK_WORDS = [
  "/system/device-mode/update",
  "=mode=advanced",
  "=container=yes",
  "=hotspot=yes",
  "=scheduler=yes",
  "=fetch=yes",
  "=activation-timeout=10m",
] as const;

function parseArchitecture(raw: string): Architecture | null {
  const normalized = raw.trim().toLowerCase();
  return (KNOWN_ARCHITECTURES.find((a) => a === normalized) as Architecture | undefined) ?? null;
}

function parseRosBoolean(raw: string | undefined): boolean {
  return raw === "true" || raw === "yes";
}

async function connectClient(router: typeof routers.$inferSelect, timeoutMs = 20000) {
  if (!router.host || !router.username || !router.passwordEncrypted) {
    throw new Error("Router is missing connection details.");
  }
  const password = decryptSecret(router.passwordEncrypted);
  const client = new RouterOSClient();
  if (isTunnelMethod(router.connectionMethod)) {
    const tunnel = await openRouterTunnelWithRetry(router.host, router.apiPort ?? 8728, timeoutMs);
    await client.connectViaStream(tunnel.stream, router.username, password, timeoutMs);
  } else {
    await client.connect(router.host, router.apiPort ?? 8728, router.username, password, timeoutMs);
  }
  return client;
}

export type DetectedRouter = {
  boardName: string;
  architectureName: string;
  architecture: Architecture | null;
  model: MikrotikModel | null;
  hasUsbStorage: boolean;
  /** Clé présente mais pas en ext4 : MikHmon ne l'utilisera qu'après l'avoir effacée. */
  usbToErase: { slot: string; fs: string } | null;
  /** True if the device itself reports a second WiFi radio (wifi2), whether
   * or not its board name matched the static catalog above — this is the
   * value the auto-setup actually relies on for "did we recognize the
   * model", since it's read straight from RouterOS instead of guessed from
   * a name string that varies by firmware/locale. */
  dualBand: boolean;
  /** False on wired-only boards (RB4011iGS+RM, RB3011, RB5009, hEX…) —
   * the device reports no /interface/wifi rows and the catalog confirms
   * wifiBands "none". The auto-setup then treats the SSID as not
   * applicable instead of deriving one from the hotspot name. Unknown
   * boards with no live rows but no catalog entry stay true (show the
   * field rather than wrongly hiding it). */
  hasWifi: boolean;
  /** RouterOS Container only runs on arm/arm64/tile builds — mipsbe/mmips/
   * smips boards (RB951, hEX, hEX S, plain wAP, ...) can't run MikHmon at
   * all, so the auto-setup must skip that step on those rather than fail. */
  supportsContainers: boolean;
  routerosVersion: string;
  /** "home" | "basic" | "advanced" | "rose" — see
   * https://help.mikrotik.com/docs/spaces/ROS/pages/93749258/Device-mode.
   * Container is OFF by default in every mode except ROSE, even on
   * container-capable hardware, until explicitly unlocked. */
  deviceMode: string | null;
  /** The device-mode "container" flag itself — independent from
   * supportsContainers (architecture). Both must be true for the container
   * step to actually run. */
  containerFeatureEnabled: boolean | null;
  /** True on boards confirmed to need a USB stick for MikHmon's container
   * storage (L009, hAP ax³, Chateau PRO ax — onboard flash is too small)
   * — see device-catalog.ts. False for boards confirmed to work off
   * onboard flash/tmpfs alone (hAP ax lite, hAP ax²), and also false for
   * any unrecognized board (no basis to warn either way). */
  requiresUsbForContainer: boolean;
  /** True on boards with enough internal storage (RB4011 series, RB3011,
   * RB5009) to hold the MikHmon image directly on their own disk slot or
   * Files directory instead of the RAM-backed tmpfs scratch space — see
   * device-catalog.ts. Only takes effect when hasUsbStorage is false (a
   * plugged-in USB stick still wins). */
  hasLargeOnboardStorage: boolean;
  /** True sur les modèles enterprise à eMMC interne (CCR2004/2116/2216,
   * CRS354…) — catalogue + confirmation live d'un disque interne non-tmpfs.
   * Ces boards utilisent "disk1" et JAMAIS tmpfs (scénario 3). */
  hasEmmcStorage: boolean;
  /** True si un slot RAM "tmp" (tmpfs) existe déjà sur le routeur — utilisé
   * pour éviter de recréer le slot et pour informer l'UI (scénario 2). */
  hasTmpfsSlot: boolean;
};

/**
 * Reads /system/resource and /system/routerboard from the live device and
 * matches the reported board against the supported-models catalog, so the
 * auto-setup wizard can skip asking the admin things RouterOS already knows
 * (5GHz availability, ARM32 vs ARM64, whether there's a USB slot to use for
 * the container image instead of onboard flash/tmpfs).
 */
export async function detectRouterModel(routerId: string) {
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

  let client: RouterOSClient;
  try {
    client = await connectClient(router);
  } catch (err) {
    return {
      error:
        err instanceof Error ? `Le routeur ne répond pas : ${err.message}` : "Le routeur ne répond pas.",
    };
  }

  try {
    const [resource] = await client.talk(["/system/resource/print"]);
    const [board] = await client.talk(["/system/routerboard/print"]).catch(() => []);
    const usbRows = await client.talk(["/system/resource/usb/print"]).catch(() => []);
    const diskRows = await client.talk(["/disk/print"]).catch(() => []);
    const wifiRows = await client.talk(["/interface/wifi/print"]).catch(() => []);
    const [deviceModeRow] = await client.talk(["/system/device-mode/print"]).catch(() => []);

    // Prefer the marketing board-name RouterOS exposes on /system/resource;
    // fall back to /system/routerboard's internal part number only if that's
    // blank (some firmware/locale combos omit one or the other).
    const boardName = resource?.["board-name"] || board?.model || "";
    const architectureName = resource?.["architecture-name"] ?? "";
    const architecture = parseArchitecture(architectureName);
    const model = findMikrotikModel(boardName) ?? findMikrotikModel(board?.model);

    // Signaux stockage live (/disk/print) : une clé USB apparaît en slot "usb1"
    // (parfois AVANT que /system/resource/usb/print ne la reporte, d'où le
    // cross-check) ; un disque interne persistant est un slot "disk…" NON tmpfs ;
    // le slot RAM est "tmp".
    const usb1DiskLive = diskRows.some((d) => d.slot === "usb1");
    const internalNonTmpfsDisk = diskRows.some(
      (d) => typeof d.slot === "string" && /^disk\d*$/i.test(d.slot) && d.type !== "tmpfs",
    );
    const hasTmpfsSlot = diskRows.some((d) => d.slot === "tmp");

    const detected: DetectedRouter = {
      boardName,
      architectureName,
      architecture,
      model,
      // Cross-check : slot usb1 dans /disk/print compte comme USB même si
      // /system/resource/usb/print est vide (certains builds ne le peuplent pas).
      hasUsbStorage: usbRows.length > 0 || usb1DiskLive,
      usbToErase: usbToErase(diskRows),
      // wifi2 existing live is the primary signal, but if the catalog
      // already confirms a dual-band board, trust that too — a flaky/empty
      // /interface/wifi/print read should never under-report capability.
      dualBand: wifiRows.some((r) => r.name === "wifi2") || model?.wifiBands === "2.4+5",
      // Live radios win; with none listed, the catalog decides — and an
      // unrecognized board defaults to true so the SSID field never
      // disappears wrongly.
      hasWifi: wifiRows.length > 0 || (model ? model.wifiBands !== "none" : true),
      // Read straight from the device's reported architecture, not the
      // catalog match — works even for boards absent from the table above.
      supportsContainers: architecture ? architectureSupportsContainers(architecture) : true,
      routerosVersion: resource?.version ?? "",
      deviceMode: deviceModeRow?.mode ?? null,
      requiresUsbForContainer: model?.requiresUsbForContainer ?? false,
      // Live internal-disk-slot detection (same signal install-vpn/route.ts's
      // bootstrap script uses) takes priority over the static catalog flag,
      // so any board reporting its own internal disk slot ("disk1", "disk2",
      // …) is recognized even if it isn't listed in device-catalog.ts yet.
      hasLargeOnboardStorage:
        internalNonTmpfsDisk ||
        (model?.hasLargeOnboardStorage ?? false) ||
        (model?.hasEmmcStorage ?? false),
      // eMMC = distingué du NAND par le catalogue (les deux exposent "disk1" en
      // live, indiscernables via /disk/print). Renforcé par la présence d'un
      // disque interne non-tmpfs. Sert au badge « eMMC » + garantit never-tmpfs.
      hasEmmcStorage: (model?.hasEmmcStorage ?? false) || (internalNonTmpfsDisk && !!model?.hasEmmcStorage),
      hasTmpfsSlot,
      containerFeatureEnabled: deviceModeRow ? parseRosBoolean(deviceModeRow.container) : null,
    };

    return { success: true, detected };
  } catch (err) {
    return {
      error:
        err instanceof Error ? `Detection failed: ${err.message}` : "Detection failed.",
    };
  } finally {
    client.close();
  }
}

/**
 * Requests the device-mode change to advanced + container=yes. This is as
 * far as any script — ours or anyone else's — can automate this: MikroTik
 * requires a physical confirmation (reset button press, or a cold
 * power-cycle) within the activation window before the change actually
 * takes effect, specifically so a remote attacker (or a buggy script)
 * can't silently unlock a device. See
 * https://help.mikrotik.com/docs/spaces/ROS/pages/93749258/Device-mode.
 */
export async function requestDeviceModeUnlock(routerId: string) {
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

  let client: RouterOSClient;
  try {
    client = await connectClient(router);
  } catch (err) {
    return {
      error:
        err instanceof Error ? `Le routeur ne répond pas : ${err.message}` : "Le routeur ne répond pas.",
    };
  }

  try {
    await client.talk([...DEVICE_MODE_UNLOCK_WORDS]);
    return {
      success: true,
      message:
        "Demande envoyée. Pour confirmer : appuyez sur le bouton reset/mode de l'appareil, ou débranchez/rebranchez son alimentation, dans les 10 prochaines minutes. Le routeur redémarrera automatiquement une fois confirmé.",
    };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Échec de la demande de déverrouillage : ${err.message}`
          : "Échec de la demande de déverrouillage.",
    };
  } finally {
    client.close();
  }
}
