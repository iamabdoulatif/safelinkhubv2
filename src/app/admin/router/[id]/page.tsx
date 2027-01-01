import { dernierContact } from "@/lib/mikrotik/dernier-contact";
import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import RouterThumb from "@/components/RouterThumb";
import { getRouterJournal } from "@/lib/dashboard/journal";
import { listRouterServices } from "@/lib/mikrotik/router-services";
import { getDb } from "@/lib/db";
import { bridges, routerPortForwards, routerTrafficSamples } from "@/lib/db/schema";
import { can } from "@/lib/auth/roles";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import { getRouterForOrg } from "@/lib/org/member-sites";
import SerialLockPanel from "./SerialLockPanel";
import SerialBlockedNotice from "@/components/mikrotik/SerialBlockedNotice";
import HeaderActions from "./HeaderActions";
import LiveStatus from "./LiveStatus";
import LiveSync from "../LiveSync";
import { linkTypeLabel } from "@/lib/mikrotik/link-usage";
import { internetProvider } from "@/lib/mikrotik/internet-providers";
import RouterDetailTabs from "./RouterDetailTabs";
import { getOrgDial } from "@/lib/portal/org-dial";
import RouterLocationCard from "@/components/mikrotik/RouterLocationCard";
import { isTunnelMethod, tunnelLabel } from "@/lib/mikrotik/tunnel-methods";
import { getTr } from "@/lib/i18n/phrases/server";
import type { Tr } from "@/lib/i18n/phrases/translate";

function formatUptime(tr: Tr, seconds: number) {
  if (seconds <= 0) return "0m";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (days) parts.push(tr("{0} j", [days]));
  if (hours) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(" ");
}

function timeAgo(tr: Tr, date: Date | null) {
  if (!date) return tr("jamais");
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return tr("à l'instant");
  if (seconds < 3600) return tr("il y a {0} min", [Math.floor(seconds / 60)]);
  if (seconds < 86400) return tr("il y a {0} h", [Math.floor(seconds / 3600)]);
  return tr("il y a {0} j", [Math.floor(seconds / 86400)]);
}

/** Vrai au-delà de 15 min sans relevé : les compteurs racontent le passé. */
function isStale(date: Date | null) {
  return !date || Date.now() - date.getTime() > 15 * 60 * 1000;
}

// Le test de débit (server action « speedTestRouter » de cette page) attend la
// fin d'un téléchargement de test côté routeur, jusqu'à ~75 s sur un lien lent —
// au-delà du timeout par défaut des Server Actions. On le relève ici (les
// actions héritent du maxDuration de la page qui les invoque).
export const maxDuration = 120;

function parseTab(value: string | undefined) {
  return value === "multiwan" ||
    value === "history" ||
    value === "diagnostic" ||
    value === "filter" ||
    value === "usage" ||
    value === "resources" ||
    value === "services"
    ? value
    : "overview";
}

export default async function RouterDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const tr = await getTr();
  const { id } = await params;
  const tab = parseTab((await searchParams)?.tab);
  const session = await getSession();
  if (!session) notFound();

  const db = getDb();
  // Point de passage unique : superadmin → n'importe quelle org ; un membre
  // reste limité à son org ET à son périmètre de sites (RBAC par site). Un
  // routeur hors périmètre renvoie « introuvable », y compris par URL directe.
  const router = await getRouterForOrg(id, session);
  if (!router) notFound();

  const routerBridges = await db
    .select()
    .from(bridges)
    .where(eq(bridges.routerId, router.id));

  const online = router.status === "online";
  // Au-delà de 15 min sans relevé, les compteurs ci-dessous racontent le passé :
  // on le dit en tête et sur les cartes, sans obliger à lire la petite ligne.
  const vuLe = dernierContact(router);
  const staleSync = isStale(vuLe);
  const configured = routerBridges.length > 0 || Boolean(router.lastAutoSetupConfig);

  const [forwards, journal, [lastSample]] = await Promise.all([
    db.select().from(routerPortForwards).where(and(eq(routerPortForwards.routerId, router.id), eq(routerPortForwards.status, "active"))),
    getRouterJournal(router.id),
    db.select({ payload: routerTrafficSamples.payload }).from(routerTrafficSamples).where(eq(routerTrafficSamples.routerId, router.id)).orderBy(desc(routerTrafficSamples.measuredAt)).limit(1),
  ]);
  const services = await listRouterServices(router, forwards);
  // Un débit de la veille n'est pas « en ce moment ».
  const links = lastSample && !isStale(new Date(lastSample.payload.at)) ? lastSample.payload.links : [];
  const rate = (key: "rxMbps" | "txMbps") => {
    const known = links.map((l) => l[key]).filter((n): n is number => n !== null);
    return known.length ? `${known.reduce((x, y) => x + y, 0).toLocaleString(tr.locale, { maximumFractionDigits: 1 })} Mb/s` : tr("Non relevé");
  };
  const numbers = [
    // Tombé, le routeur garde en base son dernier compte : ces clients n'y sont plus.
    { label: tr("Clients connectés"), value: online ? String(router.activeUsers ?? 0) : "0" },
    { label: tr("Allumé depuis"), value: online ? formatUptime(tr, router.uptimeSeconds ?? 0) : tr("Hors ligne"), live: "uptime" as const },
    { label: tr("Débit descendant"), value: rate("rxMbps") },
    { label: tr("Débit montant"), value: rate("txMbps") },
    { label: "RouterOS", value: online ? tr("Lecture") : tr("Non lu"), live: "version" as const },
  ];
  const canManage = can(session.role, "routers");
  const tabHref = (key: string) => `/admin/router/${router.id}?tab=${key}`;
  const uses: { title: string; links: [string, string][] }[] = [
    { title: tr("Surveiller"), links: [[tr("Trafic et coupures"), tabHref("history")], [tr("Consommation par client"), tabHref("usage")], [tr("Matériel en détail"), tabHref("resources")]] },
    ...(canManage ? [{ title: tr("Configurer"), links: [[tr("Portail et réseau"), tabHref("services")], [tr("Filtrer des sites"), tabHref("filter")], [tr("Partage de charge"), tabHref("multiwan")]] as [string, string][] }] : []),
    { title: tr("Servir les clients"), links: [[tr("Générer des tickets"), "/admin/vouchers"], [tr("Forfaits et prix"), "/admin/packages"], [tr("Roaming entre zones"), "/admin/roaming"]] },
    { title: tr("Entretenir"), links: [[tr("Mises à jour et réparations"), tabHref("diagnostic")], [tr("Sauvegardes"), "/admin/router/backups"]] },
  ];

  const overview = (
    <div className="space-y-10">
      <section aria-labelledby="usages-titre">
        <h2 id="usages-titre" className="text-base font-semibold text-ink">{tr("Que voulez-vous faire ?")}</h2>
        <div className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
          {uses.map((u) => (
            <div key={u.title}>
              <h3 className="border-b border-line pb-2 text-sm font-semibold text-ink">{tr(u.title)}</h3>
              <ul className="mt-1">
                {u.links.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href} scroll={!href.includes("?tab=")} className="group flex min-h-11 items-center justify-between gap-2 text-sm text-ink-soft hover:text-ink">
                      {tr(label)}
                      <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-paper p-5">
        <h3 className="text-sm font-semibold tracking-tight text-ink">{tr("Connexion")}</h3>
        <dl className="mt-3 divide-y divide-line-soft text-sm">
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">{tr("Adresse")}</dt>
            <dd className="font-mono font-medium text-ink">
              {router.host ? `${router.host}:${router.apiPort ?? 8728}` : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">{tr("Méthode")}</dt>
            <dd className="font-medium text-ink">
              {isTunnelMethod(router.connectionMethod) ? tr("Tunnel {0}", [tunnelLabel(router.connectionMethod)]) : tr("Directe (API)")}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">{internetProvider(router.internetProvider) ? tr("Fournisseur internet") : tr("Type de lien")}</dt>
            <dd className="text-right font-medium text-ink">{tr(internetProvider(router.internetProvider)?.name ?? linkTypeLabel(router.linkType))}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">{tr("Modèle")}</dt>
            <dd className="font-mono font-medium text-ink">{router.model ?? "—"}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">{tr("Ajouté le")}</dt>
            <dd className="font-medium text-ink">
              {new Intl.DateTimeFormat(tr.locale, { dateStyle: "long" }).format(router.createdAt)}
            </dd>
          </div>
          {/* Où la zone se trouve VRAIMENT. Saisie à l'enregistrement, et
              corrigeable ici : sans ce chemin, tout le parc déjà en place
              serait resté sans adresse, à vie. */}
          <RouterLocationCard
            routerId={router.id}
            latitude={router.latitude}
            longitude={router.longitude}
            street={router.locationStreet}
            neighbourhood={router.locationNeighbourhood}
            commune={router.locationCommune}
            country={router.locationCountry}
          />
        </dl>
      </section>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h3 className="text-sm font-semibold tracking-tight text-ink">{tr("Réseaux du routeur")}</h3>
        {routerBridges.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">
            {tr("Aucun réseau pour l'instant : l'assistant guidé en crée un.")}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line-soft text-sm">
            {routerBridges.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono font-semibold text-ink">{b.name}</span>
                <span className="flex items-center gap-2">
                  <span className="rounded-full bg-clay px-2.5 py-0.5 font-mono text-xs text-ink">
                    {b.gatewayIp}/{b.subnetBits}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      b.hotspotEnabled ? "bg-brand text-slate-deep" : "bg-clay text-ink-soft"
                    }`}
                  >
                    {b.hotspotEnabled ? "Hotspot" : "LAN"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h3 className="text-sm font-semibold tracking-tight text-ink">{tr("Dernières opérations")}</h3>
        {journal.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">{tr("Rien pour l'instant : sauvegardes, installations et accès s'inscriront ici.")}</p>
        ) : (
          <ol className="mt-2 divide-y divide-line-soft text-sm">
            {journal.map((j) => (
              <li key={j.id} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className={`font-medium ${j.failed ? "text-err" : "text-ink"}`}>{tr(j.title)}</span>
                  <time dateTime={new Date(j.at).toISOString()} className="shrink-0 text-[13px] text-ink-soft">{timeAgo(tr, new Date(j.at))}</time>
                </div>
                {j.detail && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-soft">{tr(j.detail)}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
    </div>
  );

  return (
    <div className="animate-fade-in-up">
      {/* En-tête : qui est ce routeur, dans quel état, et le geste du quotidien. */}
      <header className="flex flex-col gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <RouterThumb model={router.model} size={64} className="rounded-2xl" />
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-ink md:text-[28px] md:leading-9">
              {router.name}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-ink-soft">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${
                  online ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
                }`}
              >
                <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
                  {online && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60 motion-reduce:hidden" />
                  )}
                  <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${online ? "bg-ok" : "bg-err"}`} />
                </span>
                {online ? tr("En ligne") : router.serialBlocked ? tr("Bloqué") : tr("Hors ligne")}
              </span>
              {configured && (
                <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-slate-deep">{tr("Configuré")}</span>
              )}
              <span className="font-mono text-[13px]">
                {router.host ? `${router.host}:${router.apiPort ?? 8728}` : "adresse inconnue"}
              </span>
              {router.model && (
                <>
                  <span aria-hidden="true" className="hidden text-line-strong sm:inline">·</span>
                  <span className="basis-full sm:basis-auto">{router.model}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <LiveSync routerId={router.id} />
        <HeaderActions routerId={router.id} routerName={router.name} online={online} canManage={canManage} />
      </header>

      {!online && router.serialBlocked && (
        <div className="mt-6">
          {isSuperAdmin(session.role) ? (
            <SerialLockPanel routerId={router.id} blocked />
          ) : (
            <SerialBlockedNotice routerId={router.id} serial={router.serialBlocked} superadmin={false} />
          )}
        </div>
      )}

      <LiveStatus
        routerId={router.id}
        online={online}
        cpu={!online || router.cpuLoad === null ? null : Math.round(Number(router.cpuLoad))}
        memory={!online || router.memoryUsage === null ? null : Math.round(Number(router.memoryUsage))}
        numbers={numbers}
        tunnel={isTunnelMethod(router.connectionMethod) ? tr("Tunnel {0}", [tunnelLabel(router.connectionMethod)]) : null}
        services={services}
        canManage={canManage}
      />
      {staleSync && (
        <p role="status" className="mt-2 text-xs font-medium text-warn">
          {tr("Dernière réponse du routeur : ")}{timeAgo(tr, vuLe)}.
        </p>
      )}

      <RouterDetailTabs
        routerId={router.id}
        routerName={router.name}
        online={online}
        pays={(await getOrgDial(router.orgId)).iso2}
        overview={overview}
        initialTab={tab}
      />

      {/* Le verrou de série est un mécanisme de plateforme, pas de compte : il
          n'a de sens que pour le superadmin, et il n'est utile que lorsque le
          routeur est justement hors ligne. */}
      {isSuperAdmin(session?.role) && !online && !router.serialBlocked && <SerialLockPanel routerId={router.id} />}
    </div>
  );
}
