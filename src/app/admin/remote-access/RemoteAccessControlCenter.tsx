"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Router as RouterIcon,
  Search,
  ShieldCheck,
  Stethoscope,
  Wifi,
  Wrench,
} from "lucide-react";
import {
  connectionMethodLabel,
  filterControlCenterRouters,
  getControlCenterMetrics,
  requiresAction,
  requiresVerification,
  routerStatusLabel,
  serviceLabel,
  timeAgo,
  type ControlCenterFilters,
  type RemoteAccessControlForward,
  type RemoteAccessControlRouter,
} from "@/lib/remote-access/control-center";
import RemoteAccessTunnelDialog from "./RemoteAccessTunnelDialog";

type Props = {
  routers: RemoteAccessControlRouter[];
  temporaryPassCount: number;
  temporaryPassExpiresAt: string | null;
};

type Status = ControlCenterFilters["status"];
type Method = ControlCenterFilters["method"];

const SERVICE_ORDER = ["webfig", "winbox", "ssh", "mikhmon"];
const GROUPS = [
  { key: "attention", label: "À vérifier" },
  { key: "online", label: "En ligne" },
  { key: "other", label: "Remplacés" },
] as const;

function groupOf(router: RemoteAccessControlRouter) {
  if (requiresAction(router) || requiresVerification(router)) return "attention";
  return router.status === "online" ? "online" : "other";
}

/* Horloge à la minute. Côté serveur : null (date absolue), pour que
   l'hydratation ne bute pas sur un « il y a 2 min » devenu « 3 min ». */
function subscribeMinute(onTick: () => void) {
  const timer = window.setInterval(onTick, 60_000);
  return () => window.clearInterval(timer);
}
const minuteNow = () => Math.floor(Date.now() / 60_000) * 60_000;
const serverNow = () => null;

function dateLabel(value: string | null) {
  if (!value) return "Aucune activité connue";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function seenLabel(value: string | null, now: number | null) {
  return now === null ? dateLabel(value) : timeAgo(value, now);
}

function expiryLabel(value: string | null) {
  if (!value) return "Sans échéance";
  return `Expire le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value))}`;
}

function auditLabel(action: string) {
  const labels: Record<string, string> = {
    credentials_revealed: "Identifiants révélés",
    copied: "Accès copiés",
    link_copied: "Lien copié",
    whatsapp_prepared: "Message WhatsApp préparé",
    replacement_started: "Remplacement démarré",
    replacement_completed: "Remplacement terminé",
  };
  return labels[action] ?? action.replaceAll("_", " ");
}

function dotClass(router: RemoteAccessControlRouter) {
  if (requiresAction(router)) return "bg-err";
  if (requiresVerification(router)) return "bg-warn";
  if (router.status === "online") return "bg-ok";
  return "bg-line-soft";
}

function sortedForwards(router: RemoteAccessControlRouter) {
  const rank = (service: string) => {
    const index = SERVICE_ORDER.indexOf(service);
    return index === -1 ? SERVICE_ORDER.length : index;
  };
  return [...router.activeForwards].sort((a, b) => rank(a.service) - rank(b.service));
}

const opensInBrowser = (service: string) => service === "webfig" || service === "mikhmon";

const chip =
  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 text-xs font-semibold text-ink hover:bg-clay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

function AccessChip({
  forward,
  copied,
  onCopy,
}: {
  forward: RemoteAccessControlForward;
  copied: boolean;
  onCopy: (id: string, value: string) => void;
}) {
  const label = serviceLabel(forward.service);
  if (!forward.endpoint) return null;
  if (opensInBrowser(forward.service)) {
    return (
      <a href={forward.endpoint} target="_blank" rel="noreferrer" className={chip} title={forward.endpoint} aria-label={`Ouvrir ${label} dans un nouvel onglet`}>
        {label} <ExternalLink className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />
      </a>
    );
  }
  return (
    <button type="button" onClick={() => onCopy(forward.id, forward.endpoint!)} className={chip} title={forward.endpoint} aria-label={`Copier l’adresse ${label}`}>
      {copied ? <>Copié <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" /></> : <>{label} <Copy className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" /></>}
    </button>
  );
}

function RowActions({
  router,
  copiedId,
  onCopy,
}: {
  router: RemoteAccessControlRouter;
  copiedId: string | null;
  onCopy: (id: string, value: string) => void;
}) {
  if (requiresAction(router)) {
    return (
      <Link href={`/admin/remote-access/${router.id}`} className={`${chip} border-err/40`}>
        <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Finaliser
      </Link>
    );
  }
  // Routeur muet : ses accès ne répondent pas, le bon geste est le diagnostic.
  if (requiresVerification(router)) {
    return (
      <Link href={`/admin/router/${router.id}?tab=diagnostic`} className={`${chip} border-warn/50`}>
        <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" /> Diagnostiquer
      </Link>
    );
  }
  if (router.status !== "online") return null;
  const forwards = sortedForwards(router).filter((forward) => forward.endpoint);
  if (forwards.length === 0) {
    return (
      <Link href={`/admin/remote-access/${router.id}`} className={chip}>
        Ouvrir un accès <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <>
      {forwards.map((forward) => (
        <AccessChip key={forward.id} forward={forward} copied={copiedId === forward.id} onCopy={onCopy} />
      ))}
    </>
  );
}

function RowDetail({
  router,
  copiedId,
  onCopy,
}: {
  router: RemoteAccessControlRouter;
  copiedId: string | null;
  onCopy: (id: string, value: string) => void;
}) {
  const forwards = sortedForwards(router);
  return (
    <div className="grid gap-5 border-t border-line-soft bg-clay/40 px-4 py-4 sm:px-5 md:grid-cols-2">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Accès publiés</h3>
        {forwards.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Aucun accès direct actif pour ce routeur.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {forwards.map((forward) => (
              <li key={forward.id} className="rounded-lg border border-line-soft bg-paper p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{serviceLabel(forward.service)}</span>
                  <span className="text-xs text-ink-soft">{expiryLabel(forward.expiresAt)}</span>
                </div>
                {forward.endpoint ? (
                  <button
                    type="button"
                    onClick={() => onCopy(forward.id, forward.endpoint!)}
                    className="mt-1.5 flex w-full items-center justify-between gap-2 rounded bg-clay px-2 py-1.5 text-left font-mono text-xs text-ink hover:bg-line-soft"
                    aria-label={`Copier ${forward.endpoint}`}
                  >
                    <span className="break-all">{copiedId === forward.id ? "Copié dans le presse-papiers" : forward.endpoint}</span>
                    <Copy className="h-3.5 w-3.5 shrink-0 text-ink-soft" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="mt-1.5 text-xs text-ink-soft">Hôte public non configuré.</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-ink-soft">État</dt>
          <dd className="font-semibold text-ink">{routerStatusLabel(router.status)}</dd>
          <dt className="text-ink-soft">Tunnel</dt>
          <dd className="text-ink">
            {connectionMethodLabel(router.connectionMethod)}
            {router.tunnelIp && <span className="ml-1.5 font-mono text-xs text-ink-soft">{router.tunnelIp}</span>}
          </dd>
          <dt className="text-ink-soft">Dernier contact</dt>
          <dd className="text-ink">{dateLabel(router.lastSyncAt)}</dd>
        </dl>
        {router.auditEvents.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Activité récente</h3>
            <ul className="mt-2 space-y-1.5">
              {router.auditEvents.map((event) => (
                <li key={event.id} className="flex flex-wrap gap-x-2 text-xs">
                  <span className="font-semibold text-ink">{auditLabel(event.action)}</span>
                  <span className="text-ink-soft">{dateLabel(event.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/remote-access/${router.id}`} className="btn btn-sm btn-secondary inline-flex items-center gap-1.5">
            Espace routeur <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link href={`/admin/router/${router.id}`} className="btn btn-sm btn-ghost inline-flex items-center gap-1.5">
            Fiche du routeur
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function RemoteAccessControlCenter({
  routers,
  temporaryPassCount,
  temporaryPassExpiresAt,
}: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [method, setMethod] = useState<Method>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const now = useSyncExternalStore(subscribeMinute, minuteNow, serverNow);

  const filteredRouters = useMemo(
    () => filterControlCenterRouters(routers, { query, status, method, incidentOnly: false }),
    [method, query, routers, status],
  );
  const metrics = useMemo(() => getControlCenterMetrics(routers), [routers]);
  const attentionCount = metrics.verificationCount + metrics.actionRequiredCount;
  // Le filtre tunnel n'a de sens que sur un parc qui en mélange plusieurs.
  const mixedTunnels = useMemo(() => new Set(routers.map((router) => router.connectionMethod)).size > 1, [routers]);
  const hasFilters = Boolean(query || status !== "all" || method !== "all");

  function resetFilters() {
    setQuery("");
    setStatus("all");
    setMethod("all");
  }

  async function copyEndpoint(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
    } catch {
      setCopiedId(null);
    }
  }

  const segments: { value: Status; label: string; count: number }[] = [
    { value: "all", label: "Tous", count: metrics.routerCount },
    { value: "online", label: "En ligne", count: metrics.onlineCount },
    { value: "attention", label: "À vérifier", count: attentionCount },
  ];

  return (
    <div className="animate-fade-in-up">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand-deep">
            <Wifi className="h-4 w-4" aria-hidden="true" /> Centre de contrôle
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Accès distant</h1>
          <p className="mt-1 text-sm text-ink-soft">
            <span className="font-semibold text-ink tabular-nums">{metrics.onlineCount} / {metrics.routerCount}</span> routeurs en ligne
            {" · "}
            <span className="font-semibold text-ink tabular-nums">{metrics.activeAccessCount}</span> accès actif{metrics.activeAccessCount > 1 ? "s" : ""}
          </p>
        </div>
        <RemoteAccessTunnelDialog openFromUrl />
      </header>

      {temporaryPassCount > 0 && (
        <section className="mt-5 flex items-start gap-3 rounded-xl border border-ok/40 bg-ok-soft px-4 py-3 text-sm text-ink">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
          <p>
            <strong>{temporaryPassCount} pass temporaire{temporaryPassCount > 1 ? "s" : ""} actif{temporaryPassCount > 1 ? "s" : ""}</strong>
            <span className="text-ink-soft"> · accès gratuit {temporaryPassExpiresAt ? `jusqu’au ${dateLabel(temporaryPassExpiresAt)}` : "en cours"}.</span>
          </p>
        </section>
      )}

      <section className="mt-6" aria-label="Vos routeurs">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div role="group" aria-label="Filtrer par état" className="flex shrink-0 overflow-x-auto rounded-xl border border-line bg-paper p-1">
            {segments.map((segment) => (
              <button
                key={segment.value}
                type="button"
                aria-pressed={status === segment.value}
                onClick={() => setStatus(segment.value)}
                className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${
                  status === segment.value ? "bg-ink text-paper" : "text-ink hover:bg-clay"
                }`}
              >
                {segment.value === "attention" && segment.count > 0 && (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
                )}
                {segment.label}
                <span className="tabular-nums opacity-70">{segment.count}</span>
              </button>
            ))}
          </div>
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Rechercher un routeur, un accès ou un endpoint</span>
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              type="search"
              placeholder="Rechercher un routeur, un accès ou une IP"
              className="min-h-11 w-full rounded-xl border border-line bg-paper py-2 pl-10 pr-3 text-sm text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            />
          </label>
          {mixedTunnels && (
            <label className="md:w-44">
              <span className="sr-only">Filtrer par tunnel</span>
              <select value={method} onChange={(event) => setMethod(event.target.value as Method)} className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm text-ink">
                <option value="all">Tous les tunnels</option>
                <option value="wireguard">WireGuard</option>
                <option value="openvpn">OpenVPN</option>
                <option value="sstp">SSTP</option>
                <option value="direct">Sans tunnel</option>
              </select>
            </label>
          )}
        </div>

        {routers.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-paper px-6 py-14 text-center">
            <RouterIcon className="mx-auto h-8 w-8 text-ink-soft" aria-hidden="true" />
            <p className="mt-3 font-semibold text-ink">Aucun routeur configuré</p>
            <p className="mt-1 text-sm text-ink-soft">Installez un tunnel pour connecter votre premier MikroTik.</p>
            <div className="mt-5"><RemoteAccessTunnelDialog /></div>
          </div>
        ) : filteredRouters.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-paper px-6 py-14 text-center">
            <Search className="mx-auto h-8 w-8 text-ink-soft" aria-hidden="true" />
            <p className="mt-3 font-semibold text-ink">Aucun routeur ne correspond à ces filtres</p>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="btn btn-sm btn-secondary mt-4">Effacer les filtres</button>
            )}
          </div>
        ) : (
          <div className="mt-4 overflow-hidden rounded-xl border border-line bg-paper">
            {GROUPS.map((group) => {
              const rows = filteredRouters.filter((router) => groupOf(router) === group.key);
              if (rows.length === 0) return null;
              return (
                <section key={group.key} aria-label={group.label}>
                  <h2 className="flex items-center gap-2 border-b border-line-soft bg-clay px-4 py-2 font-mono text-xs font-semibold uppercase tracking-widest text-ink-soft">
                    {group.label} <span className="tabular-nums">{rows.length}</span>
                  </h2>
                  <ul className="divide-y divide-line-soft">
                    {rows.map((router) => {
                      const open = openId === router.id;
                      const attention = group.key === "attention";
                      const tunnel = router.connectionMethod === "vpn" ? null : connectionMethodLabel(router.connectionMethod);
                      const meta = [
                        attention ? (router.replacementStatus === "failed" ? "Remplacement échoué" : routerStatusLabel(router.status)) : null,
                        seenLabel(router.lastSyncAt, now),
                        tunnel,
                      ].filter(Boolean).join(" · ");
                      return (
                        <li key={router.id} className={attention ? "bg-warn/5" : undefined}>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap sm:px-4">
                            <button
                              type="button"
                              onClick={() => setOpenId(open ? null : router.id)}
                              aria-expanded={open}
                              aria-controls={`ra-detail-${router.id}`}
                              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:outline-2 focus-visible:outline-ink"
                            >
                              <ChevronRight className={`h-4 w-4 shrink-0 text-ink-soft transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
                              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass(router)}`} />
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-ink">{router.name}</span>
                                <span className="block truncate text-xs text-ink-soft" title={dateLabel(router.lastSyncAt)}>{meta}</span>
                              </span>
                            </button>
                            <div className="flex w-full flex-wrap gap-1.5 pl-[3.125rem] empty:hidden sm:w-auto sm:shrink-0 sm:justify-end sm:pl-0">
                              <RowActions router={router} copiedId={copiedId} onCopy={copyEndpoint} />
                            </div>
                          </div>
                          {open && (
                            <div id={`ra-detail-${router.id}`}>
                              <RowDetail router={router} copiedId={copiedId} onCopy={copyEndpoint} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
