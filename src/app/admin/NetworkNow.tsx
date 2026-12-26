import Link from "next/link";
import { ArrowRight, KeyRound, Link2, RotateCcw, Save, TriangleAlert, Wrench, type LucideIcon } from "lucide-react";
import LineChart from "@/components/charts/LineChart";
import { buttonClass } from "@/components/ui/Button";
import type { Activity, ActivityKind, FleetCell, NetworkNow } from "@/lib/dashboard/reseau";
import type { AdminDictionary } from "@/lib/i18n/admin/fr";
import { isOfflineRouter } from "./router/fleet-health";
import { HTML_LANG, type Locale } from "@/lib/i18n/config";

type T = AdminDictionary["dashboard"];

/** Cases montrées avant de renvoyer vers la liste complète. */
const MAX_CELLS = 24;

/** « il y a 5 min », dans la langue de l'écran. */
export function ago(at: number, now: number, locale: Locale) {
  const rtf = new Intl.RelativeTimeFormat(HTML_LANG[locale], { numeric: "auto", style: "short" });
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -60) return rtf.format(Math.min(0, minutes), "minute");
  if (minutes > -48 * 60) return rtf.format(Math.round(minutes / 60), "hour");
  return rtf.format(Math.round(minutes / 1440), "day");
}

/**
 * Une zone = une case. La jauge du bas compare les zones entre elles (la plus
 * fréquentée remplit la largeur) : on voit où sont les clients sans lire.
 */
function ZoneCell({ cell, busiest, now, t, locale }: { cell: FleetCell; busiest: number; now: number; t: T["now"]; locale: Locale }) {
  const online = cell.status === "online";
  const waiting = cell.status === "pending" || cell.status === "installing";
  return (
    <Link
      href={waiting ? `/admin/settings/router-setup?router=${cell.id}` : `/admin/router/${cell.id}${online ? "" : "?tab=diagnostic"}`}
      className={`flex min-h-[4.5rem] flex-col justify-between rounded-lg border px-3 py-2.5 transition-colors ${
        online
          ? "border-transparent bg-clay hover:border-line-strong"
          : waiting
            ? "border-dashed border-line-strong hover:border-ink"
            : "border-err bg-err/10 hover:bg-err/20"
      }`}
    >
      <span title={cell.name} className="truncate text-[13px] font-medium text-ink">
        {cell.name}
      </span>
      {online ? (
        <span>
          <span className="text-xs tabular-nums text-ink-soft">{t.clients(cell.clients)}</span>
          <span aria-hidden="true" className="mt-1.5 block h-1 overflow-hidden rounded-full bg-line">
            <span className="block h-full rounded-full bg-brand" style={{ width: `${busiest ? (cell.clients / busiest) * 100 : 0}%` }} />
          </span>
        </span>
      ) : (
        <span className={`truncate text-xs ${waiting ? "text-ink-soft" : "text-err"}`}>
          {waiting ? t.configuring : cell.seenAt ? `${t.offline}, ${ago(cell.seenAt, now, locale)}` : t.offline}
        </span>
      )}
    </Link>
  );
}

export default function NetworkNowPanel({ network, now, t, locale }: { network: NetworkNow; now: number; t: T["now"]; locale: Locale }) {
  const { fleet, traffic } = network;
  if (fleet.length === 0) {
    return (
      <section className="console-nuit console-graphite rounded-2xl bg-paper px-5 py-8 sm:px-8 sm:py-10">
        <h2 className="text-2xl font-semibold tracking-tight">{t.emptyTitle}</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-ink-soft">{t.emptyText}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/admin/atelier/assistant" className={buttonClass({ size: "lg" })}>
            {t.emptyCta}
          </Link>
          <Link href="/admin/atelier" className={buttonClass({ variant: "outline", size: "lg" })}>
            {t.emptyWorkshop}
          </Link>
        </div>
      </section>
    );
  }
  const online = fleet.filter((c) => c.status === "online");
  const clients = online.reduce((sum, c) => sum + c.clients, 0);
  const busiest = Math.max(0, ...online.map((c) => c.clients));
  const hour = new Intl.DateTimeFormat(HTML_LANG[locale], { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });
  const measured = traffic.some((h) => h.down !== null);

  return (
    <section className="console-nuit console-graphite rounded-2xl bg-paper p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {t.headline(online.length, new Intl.NumberFormat(HTML_LANG[locale]).format(clients))}
          </h2>
          <p className="mt-1 text-[13px] text-ink-soft">{t.detail(fleet.length, network.siteCount)}</p>
        </div>
        <Link href="/admin/router" className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-brand-deep hover:underline">
          {fleet.length > MAX_CELLS ? t.more(fleet.length - MAX_CELLS) : t.all}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
      <div className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ul role="list" className="grid grid-cols-2 content-start gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {fleet.slice(0, MAX_CELLS).map((cell) => (
            <li key={cell.id} className="min-w-0 [&>a]:h-full">
              <ZoneCell cell={cell} busiest={busiest} now={now} t={t} locale={locale} />
            </li>
          ))}
        </ul>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t.traffic}</h3>
          {measured ? (
            <LineChart
              labels={traffic.map((h) => hour.format(h.at))}
              series={[
                { key: "down", label: t.down, color: "var(--chart-1)", values: traffic.map((h) => h.down) },
                { key: "up", label: t.up, color: "var(--chart-2)", values: traffic.map((h) => h.up) },
              ]}
              unit="mbps"
              ariaLabel={t.trafficAria}
              emptyLabel={t.trafficEmpty}
            />
          ) : (
            <p className="mt-3 text-[13px] text-ink-soft">{t.trafficEmpty}</p>
          )}
        </div>
      </div>
    </section>
  );
}

const ACTIVITY_ICONS: Record<ActivityKind, LucideIcon> = {
  offline: TriangleAlert,
  backup: Save,
  restored: RotateCcw,
  restoreFailed: TriangleAlert,
  installed: Wrench,
  installFailed: TriangleAlert,
  updated: Wrench,
  updateFailed: TriangleAlert,
  backupFailed: TriangleAlert,
  access: KeyRound,
  linked: Link2,
};

export function ActivityList({ activity, now, t, locale }: { activity: Activity[]; now: number; t: T["activity"]; locale: Locale }) {
  if (activity.length === 0) return <p className="mt-3 text-sm text-ink-soft">{t.empty}</p>;
  return (
    <ol className="mt-2 divide-y divide-line-soft">
      {activity.map((a) => {
        const Icon = ACTIVITY_ICONS[a.kind];
        const bad = a.kind === "offline" || a.kind.endsWith("Failed");
        return (
          <li key={a.id}>
            <Link href={a.href} className="group flex min-h-12 items-center gap-3 py-2 text-sm">
              <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${bad ? "text-err" : "text-ink-soft"}`} />
              <span className="min-w-0 flex-1 truncate">
                <span className={`font-medium ${bad ? "text-err" : "text-ink"}`}>{t[a.kind]}</span>
                <span className="ml-2 text-ink-soft group-hover:text-ink">{a.name}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-ink-soft">{ago(a.at, now, locale)}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** Conseils calculés sur des faits de la base, pas une réponse de l'IA. */
export function AdviceList({ network, noGateway, t }: { network: NetworkNow; noGateway: boolean; t: T["advice"] }) {
  const pending = network.fleet.filter((c) => c.status === "pending" || c.status === "installing");
  const offline = network.fleet.filter((c) => isOfflineRouter(c.status));
  const items = [
    offline.length > 0 && { text: t.offline(offline.length), cta: t.offlineCta, href: offline.length === 1 ? `/admin/router/${offline[0].id}?tab=diagnostic` : "/admin/router" },
    network.unsaved > 0 && { text: t.unsaved(network.unsaved), cta: t.unsavedCta, href: "/admin/router/backups" },
    pending.length > 0 && { text: t.pending(pending.length), cta: t.pendingCta, href: `/admin/settings/router-setup?router=${pending[0].id}` },
    noGateway && { text: t.gateway, cta: t.gatewayCta, href: "/admin/settings/payment-gateways" },
  ].filter((i) => i !== false);
  if (items.length === 0) return <p className="mt-3 text-sm text-ink-soft">{t.none}</p>;
  return (
    <ul role="list" className="mt-2 divide-y divide-info/15">
      {items.map((i) => (
        <li key={i.href} className="flex items-center justify-between gap-3 py-3">
          <p className="min-w-0 text-sm leading-5 text-ink">{i.text}</p>
          <Link href={i.href} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-info hover:underline">
            {i.cta}
          </Link>
        </li>
      ))}
    </ul>
  );
}
