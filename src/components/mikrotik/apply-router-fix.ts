import {
  cleanupRouterServices,
  fixRouterApiGroupPolicy,
  fixRouterExpirySweep,
  fixRouterMacBoundTickets,
  fixRouterMikhmonApiAccess,
  fixRouterPortalTls,
  fixRouterTicketExpiryFormat,
  fixRouterWalledGarden,
  fixRouterWifiDfs,
  installRouterMenage,
  optimizeRouterThroughput,
  optimizeRouterWifi,
  purgeRouterExpiredTickets,
  rebootRouterNow,
  reconfigureMikhmonSession,
  repairMikhmonRemoteAccess,
  repairMikhmonStorage,
  setRouterBandwidthCap,
  startMikhmonContainer,
  upgradeRouterFirmware,
} from "@/lib/mikrotik/actions";
import { repairRouterClock, repairRouterNat, setRouterWifiCountry } from "@/lib/mikrotik/router-settings-actions";
import { noterCorrectif } from "@/lib/ai/veille-actions";
import { repairTicketPortal } from "@/lib/mikrotik/serial-transfer-actions";
import type { RouterFixKind } from "@/lib/mikrotik/router-fixes";

export type RouterFixResult = { error?: string; summary?: string; needsAdmin?: boolean; needsReboot?: boolean };

const ACTIONS: Record<
  RouterFixKind,
  (routerId: string, admin?: { username: string; password: string }) => Promise<RouterFixResult | undefined>
> = {
  wifi: (id) => optimizeRouterWifi(id),
  "wifi-dfs": (id) => fixRouterWifiDfs(id),
  throughput: (id) => optimizeRouterThroughput(id),
  cap: (id) => setRouterBandwidthCap(id, 450),
  mikhmon: (id) => repairMikhmonStorage(id),
  "mikhmon-session": (id) => reconfigureMikhmonSession(id),
  "mikhmon-access": (id) => repairMikhmonRemoteAccess(id),
  "mikhmon-start": (id) => startMikhmonContainer(id),
  "rb-firmware": (id) => upgradeRouterFirmware(id),
  "api-policy": (id, admin) => fixRouterApiGroupPolicy(id, admin),
  "mikhmon-api-access": (id) => fixRouterMikhmonApiAccess(id),
  "ticket-expiry": (id) => fixRouterTicketExpiryFormat(id),
  "expiry-sweep": (id) => fixRouterExpirySweep(id),
  "services-cleanup": (id) => cleanupRouterServices(id),
  "portal-tls": (id) => fixRouterPortalTls(id),
  "walled-garden": (id) => fixRouterWalledGarden(id),
  "hotspot-relance": (id) => repairTicketPortal(id),
  "tickets-mac": (id) => fixRouterMacBoundTickets(id),
  "tickets-expires": (id) => purgeRouterExpiredTickets(id),
  menage: (id) => installRouterMenage(id),
  nat: (id) => repairRouterNat(id),
  heure: (id) => repairRouterClock(id),
  "pays-wifi": (id) => setRouterWifiCountry(id),
  redemarrage: (id, admin) => rebootRouterNow(id, admin),
};

/** Chaque action revérifie elle-même la session, le rôle et le routeur. */
export const applyRouterFix = async (
  routerId: string,
  kind: RouterFixKind,
  admin?: { username: string; password: string },
) => {
  const bilan = await ACTIONS[kind](routerId, admin);
  // Sans attendre : une note perdue ne doit ni retarder ni faire échouer le correctif.
  if (bilan && !bilan.error && !bilan.needsAdmin) void noterCorrectif(routerId, kind).catch(() => {});
  return bilan;
};
