"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Plus,
  Router as RouterIcon,
  Search,
  ShieldCheck,
  Stethoscope,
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

/* Ordre ET colonne de chaque service : sur grand écran, « WinBox » tombe
   toujours au même endroit d'un routeur à l'autre, l'œil descend tout droit. */
const SERVICE_COLUMNS: Record<string, string> = {
  webfig: "md:col-start-1",
  winbox: "md:col-start-2",
  ssh: "md:col-start-3",
  mikhmon: "md:col-start-4",
};
const SERVICE_ORDER = Object.keys(SERVICE_COLUMNS);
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

function expiryLabel(value: string) {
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
  return "bg-line-strong";
}

function sortedForwards(router: RemoteAccessControlRouter) {
  const rank = (service: string) => {
    const index = SERVICE_ORDER.indexOf(service);
    return index === -1 ? SERVICE_ORDER.length : index;
  };
  return [...router.activeForwards].sort((a, b) => rank(a.service) - rank(b.service));
}

const opensInBrowser = (service: string) => service === "webfig" || service === "mikhmon";

/* Téléphone : une barre de quatre touches égales sous le nom, icône au-dessus
   du mot. Grand écran : la même barre, sans cadre, posée en colonnes. Quatre
   boutons bordés par ligne faisaient 48 cadres pour douze routeurs. */
const accessItem =
  "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-ink first:rounded-l-lg last:rounded-r-lg active:bg-clay md:min-h-9 md:flex-row md:justify-start md:gap-2 md:rounded-lg md:px-2.5 md:text-[13px] md:hover:bg-clay";

function AccessItem({
  forward,
  copied,
  onCopy,
}: {
  forward: RemoteAccessControlForward & { endpoint: string };
  copied: boolean;
  onCopy: (id: string, value: string) => void;
}) {
  const label = serviceLabel(forward.service);
  const className = `${accessItem} ${SERVICE_COLUMNS[forward.service] ?? ""}`;
  const icon = "h-4 w-4 shrink-0 text-ink-soft md:order-last md:h-3.5 md:w-3.5";
  if (opensInBrowser(forward.service)) {
    return (
      <a href={forward.endpoint} target="_blank" rel="noreferrer" className={className} title={forward.endpoint} aria-label={`Ouvrir ${label} dans un nouvel onglet`}>
        <ExternalLink className={icon} aria-hidden="true" />
        {label}
      </a>
    );
  }
  return (
    <button type="button" onClick={() => onCopy(forward.id, forward.endpoint)} className={className} title={forward.endpoint} aria-label={`Copier l’adresse ${label}`}>
      {copied ? <Check className={`${icon} text-ok`} aria-hidden="true" /> : <Copy className={icon} aria-hidden="true" />}
      {copied ? "Copié" : label}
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
      <Link href={`/admin/remote-access/${router.id}`} className="btn btn-sm btn-outline shrink-0">
        <Wrench className="h-4 w-4" aria-hidden="true" /> Finaliser
      </Link>
    );
  }
  // Routeur muet : ses accès ne répondent pas, le bon geste est le diagnostic.
  if (requiresVerification(router)) {
    return (
      <Link href={`/admin/router/${router.id}?tab=diagnostic`} className="btn btn-sm btn-outline shrink-0">
        <Stethoscope className="h-4 w-4" aria-hidden="true" /> Diagnostiquer
      </Link>
    );
  }
  if (router.status !== "online") return null;
  const forwards = sortedForwards(router).flatMap((forward) =>
    forward.endpoint ? [{ ...forward, endpoint: forward.endpoint }] : [],
  );
  if (forwards.length === 0) {
    return (
      <Link href={`/admin/remote-access/${router.id}`} className="btn btn-sm btn-outline shrink-0">
        <Plus className="h-4 w-4" aria-hidden="true" /> Ouvrir un accès
      </Link>
    );
  }
  return (
    <div className="flex w-full divide-x divide-line rounded-lg border border-line md:grid md:w-auto md:shrink-0 md:grid-cols-[repeat(4,7rem)] md:divide-x-0 md:border-0">
      {forwards.map((forward) => (
        <AccessItem key={forward.id} forward={forward} copied={copiedId === forward.id} onCopy={onCopy} />
      ))}
    </div>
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
    <div className="grid gap-6 border-t border-line-soft bg-clay px-4 py-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:px-5">
      <div className="min-w-0">
        <h3 className="text-[13px] font-semibold text-ink">Adresses</h3>
        {forwards.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Aucun accès ouvert sur ce routeur.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line-soft rounded-xl border border-line bg-paper">
            {forwards.map((forward) => (
              <li key={forward.id} className="flex min-h-14 items-center gap-3 py-1.5 pl-4 pr-1.5">
                <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <p className="shrink-0 text-[13px] font-medium text-ink sm:w-24">{serviceLabel(forward.service)}</p>
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-ink-soft [overflow-wrap:anywhere]">
                      {forward.endpoint ?? "Hôte public non configuré"}
                    </p>
                    {forward.expiresAt && <p className="mt-0.5 text-xs text-ink-soft">{expiryLabel(forward.expiresAt)}</p>}
                  </div>
                </div>
                {forward.endpoint && (
                  <button
                    type="button"
                    onClick={() => onCopy(forward.id, forward.endpoint!)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-soft hover:bg-clay hover:text-ink"
                    aria-label={`Copier ${forward.endpoint}`}
                  >
                    {copiedId === forward.id
                      ? <Check className="h-4 w-4 text-ok" aria-hidden="true" />
                      : <Copy className="h-4 w-4" aria-hidden="true" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-w-0 space-y-5">
        <div>
          <h3 className="text-[13px] font-semibold text-ink">Liaison</h3>
          <dl className="mt-2 space-y-1.5 text-sm">
            <div className="flex justify-between gap-4 md:justify-start">
              <dt className="shrink-0 text-ink-soft md:w-28">Tunnel</dt>
              <dd className="text-right text-ink md:text-left">
                {connectionMethodLabel(router.connectionMethod)}
                {router.tunnelIp && <span className="ml-1.5 font-mono text-xs text-ink-soft">{router.tunnelIp}</span>}
              </dd>
            </div>
            <div className="flex justify-between gap-4 md:justify-start">
              <dt className="shrink-0 text-ink-soft md:w-28">Dernier contact</dt>
              <dd className="text-right text-ink md:text-left">{dateLabel(router.lastSyncAt)}</dd>
            </div>
          </dl>
        </div>
        {router.auditEvents.length > 0 && (
          <div>
            <h3 className="text-[13px] font-semibold text-ink">Activité récente</h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {router.auditEvents.map((event) => (
                <li key={event.id} className="flex flex-wrap justify-between gap-x-4 md:justify-start">
                  <span className="text-ink">{auditLabel(event.action)}</span>
                  <span className="text-ink-soft">{dateLabel(event.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 md:flex">
          <Link href={`/admin/remote-access/${router.id}`} className="btn btn-sm btn-secondary">Gérer les accès</Link>
          <Link href={`/admin/router/${router.id}`} className="btn btn-sm btn-outline">Fiche du routeur</Link>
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
  const [copyFailed, setCopyFailed] = useState(false);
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
      setCopyFailed(false);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
    } catch {
      setCopiedId(null);
      setCopyFailed(true);
    }
  }

  const segments: { value: Status; label: string; count: number }[] = [
    { value: "all", label: "Tous", count: metrics.routerCount },
    { value: "online", label: "En ligne", count: metrics.onlineCount },
    { value: "attention", label: "À vérifier", count: attentionCount },
  ];

  return (
    /* Marge basse : la bulle d'assistance recouvrait les boutons du dernier
       routeur, sans moyen de la dégager. */
    <div className="animate-fade-in-up pb-20">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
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
        <p className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-ok-soft px-4 py-3 text-sm leading-6 text-ink">
          <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
          <span>
            <strong className="font-semibold">{temporaryPassCount} pass temporaire{temporaryPassCount > 1 ? "s" : ""} actif{temporaryPassCount > 1 ? "s" : ""}</strong>
            {" · "}accès gratuit {temporaryPassExpiresAt ? `jusqu’au ${dateLabel(temporaryPassExpiresAt)}` : "en cours"}
          </span>
        </p>
      )}

      <section className="mt-6" aria-label="Vos routeurs">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <label className="relative block min-w-0 md:flex-1">
            <span className="sr-only">Rechercher un routeur, un accès ou un endpoint</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              type="search"
              placeholder="Routeur, accès ou adresse IP"
              className="field h-11 pl-10"
            />
          </label>
          <div role="group" aria-label="Filtrer par état" className="seg max-md:flex">
            {segments.map((segment) => (
              <button
                key={segment.value}
                type="button"
                aria-pressed={status === segment.value}
                onClick={() => setStatus(segment.value)}
                className="seg-item max-md:flex-1 max-md:justify-center"
              >
                {segment.value === "attention" && segment.count > 0 && (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
                )}
                {segment.label}
                <span className="seg-count">{segment.count}</span>
              </button>
            ))}
          </div>
          {/* Sur téléphone, taper « openvpn » dans la recherche fait le même
              tri : la liste déroulante n'y vaut pas une ligne entière. */}
          {mixedTunnels && (
            <label className="hidden md:block">
              <span className="sr-only">Filtrer par tunnel</span>
              <select value={method} onChange={(event) => setMethod(event.target.value as Method)} className="field h-11 w-44">
                <option value="all">Tous les tunnels</option>
                <option value="wireguard">WireGuard</option>
                <option value="openvpn">OpenVPN</option>
                <option value="sstp">SSTP</option>
                <option value="direct">Sans tunnel</option>
              </select>
            </label>
          )}
        </div>

        <p role="status" className="sr-only">{copiedId ? "Adresse copiée" : ""}</p>
        {copyFailed && (
          <p role="alert" className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
            Copie refusée par le navigateur. Touchez le nom du routeur : ses adresses s’affichent en entier.
          </p>
        )}

        {routers.length === 0 ? (
          <div className="mt-6 rounded-xl border border-line bg-paper px-6 py-14 text-center">
            <RouterIcon className="mx-auto h-8 w-8 text-ink-soft" aria-hidden="true" />
            <p className="mt-3 font-semibold text-ink">Aucun routeur configuré</p>
            <p className="mt-1 text-sm text-ink-soft">Installez un tunnel pour connecter votre premier MikroTik.</p>
            <div className="mt-5"><RemoteAccessTunnelDialog /></div>
          </div>
        ) : filteredRouters.length === 0 ? (
          <div className="mt-6 rounded-xl border border-line bg-paper px-6 py-14 text-center">
            <Search className="mx-auto h-8 w-8 text-ink-soft" aria-hidden="true" />
            <p className="mt-3 font-semibold text-ink">Aucun routeur ne correspond à ces filtres</p>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="btn btn-md btn-outline mt-4">Effacer les filtres</button>
            )}
          </div>
        ) : (
          GROUPS.map((group) => {
            const rows = filteredRouters.filter((router) => groupOf(router) === group.key);
            if (rows.length === 0) return null;
            return (
              <section key={group.key} aria-label={group.label} className="mt-6">
                <h2 className="flex items-baseline gap-2 text-sm font-semibold text-ink">
                  {group.label} <span className="font-normal tabular-nums text-ink-soft">{rows.length}</span>
                </h2>
                <ul className="mt-2 divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-paper">
                  {rows.map((router) => {
                    const open = openId === router.id;
                    const tunnel = router.connectionMethod === "vpn" ? null : connectionMethodLabel(router.connectionMethod);
                    const meta = [
                      group.key === "attention" ? (router.replacementStatus === "failed" ? "Remplacement échoué" : routerStatusLabel(router.status)) : null,
                      seenLabel(router.lastSyncAt, now),
                      tunnel,
                    ].filter(Boolean).join(" · ");
                    return (
                      <li key={router.id}>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 md:flex-nowrap md:px-5 md:py-2.5">
                          <button
                            type="button"
                            onClick={() => setOpenId(open ? null : router.id)}
                            aria-expanded={open}
                            aria-controls={`ra-detail-${router.id}`}
                            className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
                          >
                            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass(router)}`} />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                <span className="min-w-0 text-[15px] font-medium leading-5 text-ink [overflow-wrap:anywhere] md:truncate">{router.name}</span>
                                <ChevronDown className={`h-4 w-4 shrink-0 text-ink-soft transition-transform group-hover:text-ink ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                              </span>
                              <span className="mt-0.5 block text-[13px] text-ink-soft md:truncate" title={dateLabel(router.lastSyncAt)}>{meta}</span>
                            </span>
                          </button>
                          <RowActions router={router} copiedId={copiedId} onCopy={copyEndpoint} />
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
          })
        )}
      </section>
    </div>
  );
}
