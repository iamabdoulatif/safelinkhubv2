import { dernierContact } from "@/lib/mikrotik/dernier-contact";
export type RemoteAccessControlForward = {
  id: string;
  service: string;
  publicPort: number;
  endpoint: string | null;
  expiresAt: string | null;
};

export type RemoteAccessAuditEvent = {
  id: string;
  action: string;
  createdAt: string;
};

export type RemoteAccessControlRouter = {
  id: string;
  name: string;
  status: string;
  lastSyncAt: string | null;
  connectionMethod: string;
  tunnelIp: string | null;
  activeForwards: RemoteAccessControlForward[];
  auditEvents: RemoteAccessAuditEvent[];
  replacementStatus: string | null;
};

export type ControlCenterFilters = {
  query: string;
  status: "all" | "online" | "attention";
  method: "all" | "wireguard" | "openvpn" | "sstp" | "direct";
  incidentOnly: boolean;
};

type RouterProjectionSource = {
  id: string;
  name: string;
  status: string;
  lastSyncAt: Date | null;
  offlineAlertedAt: Date | null;
  connectionMethod: string;
  tunnelIp: string | null;
  relayShard: string | null;
};

type ForwardProjectionSource = {
  id: string;
  service: string;
  publicPort: number;
  status: string;
  expiresAt: Date | null;
};

type AuditProjectionSource = {
  id: string;
  action: string;
  createdAt: Date;
};

export function buildControlCenterRouters({
  routers,
  forwardsByRouter,
  auditsByRouter,
  replacementByRouter,
  getRelayHost,
  cloudDomainsByRouter = {},
}: {
  routers: RouterProjectionSource[];
  forwardsByRouter: Record<string, ForwardProjectionSource[]>;
  auditsByRouter: Record<string, AuditProjectionSource[]>;
  replacementByRouter: Record<string, string | null>;
  getRelayHost: (relayShard: string | null) => string;
  cloudDomainsByRouter?: Record<string, string>;
}): RemoteAccessControlRouter[] {
  return routers.map((router) => {
    const relayHost = getRelayHost(router.relayShard);
    return {
      id: router.id,
      name: router.name,
      status: router.status,
      lastSyncAt: dernierContact(router)?.toISOString() ?? null,
      connectionMethod: router.connectionMethod,
      tunnelIp: router.tunnelIp,
      activeForwards: (forwardsByRouter[router.id] ?? [])
        .filter((forward) => forward.status === "active")
        .map((forward) => {
          const cloudDomain =
            forward.service === "mikhmon" ? cloudDomainsByRouter[router.id] ?? null : null;
          const address = cloudDomain ? cloudDomain : relayHost ? `${relayHost}:${forward.publicPort}` : null;
          return {
            id: forward.id,
            service: forward.service,
            publicPort: forward.publicPort,
            endpoint:
              address && (cloudDomain || forward.service === "webfig" || forward.service === "mikhmon")
                ? `https://${address}`
                : address,
            expiresAt: forward.expiresAt?.toISOString() ?? null,
          };
        }),
      auditEvents: (auditsByRouter[router.id] ?? []).slice(0, 3).map((event) => ({
        id: event.id,
        action: event.action,
        createdAt: event.createdAt.toISOString(),
      })),
      replacementStatus: replacementByRouter[router.id] ?? null,
    };
  });
}

export function connectionMethodLabel(method: string) {
  if (method === "vpn") return "WireGuard";
  if (method === "openvpn") return "OpenVPN";
  if (method === "sstp") return "SSTP";
  return "Sans tunnel";
}

export function routerStatusLabel(status: string) {
  if (status === "online") return "En ligne";
  if (status === "pending" || status === "installing") return "Configuration requise";
  if (status === "replaced") return "Remplacé";
  return "Hors ligne";
}

export function serviceLabel(service: string) {
  const labels: Record<string, string> = {
    winbox: "WinBox",
    webfig: "WebFig",
    ssh: "SSH / SFTP",
    mikhmon: "MikHmon",
  };
  return labels[service] ?? service;
}

/** « il y a 3 min » : la date complète ne sert à rien pour juger un routeur muet. */
export function timeAgo(iso: string | null, now: number) {
  if (!iso) return "jamais vu";
  const seconds = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return "à l’instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86400)} j`;
}

export function requiresAction(router: RemoteAccessControlRouter) {
  return (
    router.status === "pending" ||
    router.status === "installing" ||
    router.replacementStatus === "failed"
  );
}

export function requiresVerification(router: RemoteAccessControlRouter) {
  return !requiresAction(router) && router.status !== "online" && router.status !== "replaced";
}

export function getControlCenterMetrics(routers: RemoteAccessControlRouter[]) {
  return {
    routerCount: routers.length,
    onlineCount: routers.filter((router) => router.status === "online").length,
    activeAccessCount: routers.reduce((count, router) => count + router.activeForwards.length, 0),
    verificationCount: routers.filter(requiresVerification).length,
    actionRequiredCount: routers.filter(requiresAction).length,
  };
}

function priority(router: RemoteAccessControlRouter) {
  if (requiresAction(router)) return 0;
  if (requiresVerification(router)) return 1;
  if (router.status === "online") return 2;
  return 3;
}

export function sortControlCenterRouters(routers: RemoteAccessControlRouter[]) {
  return [...routers].sort(
    (left, right) =>
      priority(left) - priority(right) || left.name.localeCompare(right.name, "fr"),
  );
}

export function filterControlCenterRouters(
  routers: RemoteAccessControlRouter[],
  filters: ControlCenterFilters,
) {
  const needle = filters.query.trim().toLocaleLowerCase("fr");

  return sortControlCenterRouters(routers).filter((router) => {
    if (filters.status === "online" && router.status !== "online") return false;
    if (
      filters.status === "attention" &&
      !requiresAction(router) &&
      !requiresVerification(router)
    ) {
      return false;
    }
    if (filters.method === "wireguard" && router.connectionMethod !== "vpn") return false;
    if (filters.method === "openvpn" && router.connectionMethod !== "openvpn") return false;
    if (filters.method === "sstp" && router.connectionMethod !== "sstp") return false;
    if (filters.method === "direct" && router.connectionMethod !== "direct") return false;
    if (filters.incidentOnly && !requiresAction(router) && !requiresVerification(router)) {
      return false;
    }
    if (!needle) return true;

    const haystack = [
      router.name,
      router.tunnelIp ?? "",
      connectionMethodLabel(router.connectionMethod),
      ...router.activeForwards.flatMap((forward) => [
        serviceLabel(forward.service),
        forward.endpoint ?? "",
      ]),
    ]
      .join(" ")
      .toLocaleLowerCase("fr");
    return haystack.includes(needle);
  });
}
