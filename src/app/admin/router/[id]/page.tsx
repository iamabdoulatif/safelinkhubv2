import { dernierContact } from "@/lib/mikrotik/dernier-contact";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Clock, Router as RouterIcon, Users, Cpu, MemoryStick } from "lucide-react";
import { getDb } from "@/lib/db";
import { bridges } from "@/lib/db/schema";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import { getRouterForOrg } from "@/lib/org/member-sites";
import SerialLockPanel from "./SerialLockPanel";
import SerialBlockedNotice from "@/components/mikrotik/SerialBlockedNotice";
import HeaderActions from "./HeaderActions";
import LiveSync from "../LiveSync";
import { linkTypeLabel } from "@/lib/mikrotik/link-usage";
import RouterDetailTabs from "./RouterDetailTabs";
import RouterLocationCard from "@/components/mikrotik/RouterLocationCard";
import { isTunnelMethod, tunnelLabel } from "@/lib/mikrotik/tunnel-methods";

function formatUptime(seconds: number) {
  if (seconds <= 0) return "0m";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (days) parts.push(`${days}j`);
  if (hours) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(" ");
}

function timeAgo(date: Date | null) {
  if (!date) return "jamais";
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "à l'instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86400)} j`;
}

/** Vrai au-delà de 15 min sans relevé : les compteurs racontent le passé. */
function isStale(date: Date | null) {
  return !date || Date.now() - date.getTime() > 15 * 60 * 1000;
}

/** Jauge fine sous un pourcentage : la couleur ne parle qu'au-delà du normal. */
function Meter({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, value));
  const tone = pct >= 85 ? "bg-err" : pct >= 65 ? "bg-warn" : "bg-ink";
  return (
    <div aria-hidden="true" className="mt-3 h-1 overflow-hidden rounded-full bg-clay">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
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
  const hotspotBridges = routerBridges.filter((b) => b.hotspotEnabled).length;
  const pppoeBridges = routerBridges.filter((b) => !b.hotspotEnabled).length;

  const cpu = Number(router.cpuLoad ?? 0);
  const ram = Math.round(Number(router.memoryUsage ?? 0));
  const metrics: { label: string; value: string; unit?: string; meter?: number; hint: string; icon: typeof Users }[] = [
    {
      label: "Utilisateurs actifs",
      value: String(router.activeUsers ?? 0),
      hint: `${hotspotBridges} hotspot · ${pppoeBridges} PPPoE`,
      icon: Users,
    },
    {
      label: "Uptime",
      value: formatUptime(router.uptimeSeconds ?? 0),
      hint: `synchro ${timeAgo(vuLe)}`,
      icon: Clock,
    },
    {
      label: "Charge CPU",
      value: String(cpu),
      unit: "%",
      meter: cpu,
      hint: "processeur",
      icon: Cpu,
    },
    {
      label: "Mémoire",
      value: String(ram),
      unit: "%",
      meter: ram,
      hint: "RAM utilisée",
      icon: MemoryStick,
    },
  ];

  const overview = (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="rounded-2xl border border-line bg-paper p-5">
        <h3 className="text-[15px] font-semibold tracking-tight text-ink">Connexion</h3>
        <dl className="mt-3 divide-y divide-line-soft text-sm">
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">Adresse</dt>
            <dd className="font-mono font-medium text-ink">
              {router.host ? `${router.host}:${router.apiPort ?? 8728}` : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">Méthode</dt>
            <dd className="font-medium text-ink">
              {isTunnelMethod(router.connectionMethod) ? `Tunnel ${tunnelLabel(router.connectionMethod)}` : "Directe (API)"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">Type de lien</dt>
            <dd className="font-medium text-ink">{linkTypeLabel(router.linkType)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">Modèle</dt>
            <dd className="font-mono font-medium text-ink">{router.model ?? "—"}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-soft">Ajouté le</dt>
            <dd className="font-medium text-ink">
              {new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(router.createdAt)}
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
        <h3 className="text-[15px] font-semibold tracking-tight text-ink">Bridges provisionnés</h3>
        {routerBridges.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">
            Aucun bridge pour l&apos;instant : l&apos;onglet «&nbsp;Services&nbsp;» définit la topologie.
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
  );

  return (
    <div className="animate-fade-in-up">
      {/* En-tête : qui est ce routeur, dans quel état, et le geste du quotidien. */}
      <header className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-deep text-brand md:h-14 md:w-14"
          >
            <RouterIcon className="h-6 w-6" />
          </span>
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
                {online ? "En ligne" : router.serialBlocked ? "Bloqué" : "Hors ligne"}
              </span>
              {configured && (
                <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-slate-deep">Configuré</span>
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
        <HeaderActions routerId={router.id} syncedLabel={timeAgo(vuLe)} stale={staleSync} />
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

      {/* Instruments : une seule plaque, cloisonnée au filet, plutôt que quatre cartes. */}
      <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line xl:grid-cols-4">
        {metrics.map(({ label, value, unit, meter, hint, icon: Icon }) => (
          <div key={label} className="bg-paper px-4 py-4 md:px-5 md:py-5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
              <Icon aria-hidden="true" className="h-3.5 w-3.5" />
              {label}
            </dt>
            <dd
              className={`mt-2.5 text-[26px] font-semibold leading-none tracking-tight tabular-nums md:text-[30px] ${
                staleSync ? "text-ink-soft" : "text-ink"
              }`}
            >
              {value}
              {unit && <span className="ml-0.5 text-base font-medium text-ink-soft">{unit}</span>}
            </dd>
            {meter !== undefined && <Meter value={meter} />}
            <dd className="mt-2 truncate text-xs text-ink-soft">{hint}</dd>
          </div>
        ))}
      </dl>
      {staleSync && (
        <p role="status" className="mt-2 text-xs font-medium text-warn">
          Compteurs relevés {timeAgo(vuLe)} : actualisez pour des valeurs fraîches.
        </p>
      )}

      <RouterDetailTabs
        routerId={router.id}
        routerName={router.name}
        online={online}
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
