import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowRight, Building2, KeyRound, ShieldBan, Users, type LucideIcon } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { can, type Capability } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { getAdminDict } from "@/lib/i18n/admin";
import type { atelierFr } from "@/lib/i18n/admin/atelier";
import { routerScopeForSession } from "@/lib/org/member-sites";
import { listOrgRoutersWithSite, listSites } from "@/lib/org/sites";

export const metadata: Metadata = { title: "Entreprise" };

type ItemKey = keyof (typeof atelierFr)["enterprise"]["items"];
const TODAY: { key: ItemKey; href: string; icon: LucideIcon; need?: Capability }[] = [
  { key: "members", href: "/admin/members", icon: Users, need: "members" },
  { key: "monitoring", href: "/admin/usage-analytics", icon: Activity },
  { key: "remote", href: "/admin/remote-access", icon: KeyRound, need: "routers" },
  { key: "filter", href: "/admin/router", icon: ShieldBan, need: "routers" },
];
/** Rien derrière côté serveur : une liste, jamais un bouton. */
const LATER: ItemKey[] = ["buildings", "switches", "vlan", "firewall", "siteVpn", "cameras", "wifi8021x"];

/** Espace Entreprise : d'abord les sites, puis ce qui marche, puis ce qui viendra. */
export default async function EnterpriseSpacePage() {
  const [session, dict] = await Promise.all([getSession(), getAdminDict()]);
  if (!session) return null;
  const t = dict.atelier.enterprise;
  const manage = can(session.role, "routers");
  const scope = await routerScopeForSession(session);
  const siteScope = scope.restricted ? { siteIds: scope.siteIds } : undefined;
  const [sites, routers] = await Promise.all([listSites(session.orgId, siteScope), listOrgRoutersWithSite(session.orgId, siteScope)]);
  const unassigned = routers.filter((r) => !r.siteId).length;

  return (
    <div className="animate-fade-in-up">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{t.title}</h1>
      <p className="mt-1 text-ink-soft">{t.intro}</p>

      <section aria-labelledby="ent-sites" className="console-nuit mt-6 rounded-2xl bg-slate-deep p-5 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="ent-sites" className="text-xl font-semibold tracking-tight text-ink">{t.sites}</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-soft">{t.sitesText}</p>
          </div>
          {manage && (
            <Link href="/admin/sites" className={buttonClass()}>{sites.length ? t.manageSites : t.createSite}</Link>
          )}
        </div>
        {sites.length === 0 ? (
          <p className="mt-6 text-sm text-ink">{t.noSite}</p>
        ) : (
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sites.map((site) => {
              const own = routers.filter((r) => r.siteId === site.id);
              const up = own.filter((r) => r.status === "online").length;
              return (
                <li key={site.id} className="rounded-xl bg-clay p-4">
                  <p className="flex items-center gap-2 font-medium text-ink">
                    <Building2 aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-soft" />
                    <span className="truncate">{site.name}</span>
                  </p>
                  {/* Un trait par routeur : les pannes d'une agence se comptent d'un regard. */}
                  <span aria-hidden="true" className="mt-4 flex h-1.5 gap-1">
                    {own.map((r) => (
                      <span key={r.id} className={`h-full max-w-10 flex-1 rounded-full ${r.status === "online" ? "bg-ok" : r.status === "offline" ? "bg-err" : "bg-line-strong"}`} />
                    ))}
                  </span>
                  <p className="mt-2 text-sm tabular-nums text-ink-soft">{t.online(up, own.length)}</p>
                </li>
              );
            })}
          </ul>
        )}
        {unassigned > 0 && (
          <p className="mt-5 flex flex-wrap items-center gap-x-3 text-sm text-ink">
            {t.unassigned(unassigned)}
            {manage && <Link href="/admin/sites" className="inline-flex min-h-11 items-center font-semibold text-brand-deep hover:underline">{t.assign}</Link>}
          </p>
        )}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="ent-today">
          <h2 id="ent-today" className="text-lg font-semibold tracking-tight text-ink">{t.today}</h2>
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-paper px-5">
            {TODAY.filter((i) => !i.need || can(session.role, i.need)).map(({ key, href, icon: Icon }) => (
              <li key={key}>
                <Link href={href} className="group flex items-center gap-4 py-4">
                  <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-brand-deep" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink group-hover:underline">{t.items[key].title}</span>
                    <span className="block text-sm text-ink-soft">{t.items[key].text}</span>
                  </span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-soft" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="ent-later">
          <h2 id="ent-later" className="text-lg font-semibold tracking-tight text-ink">{t.later}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t.laterText}</p>
          <dl className="mt-3 divide-y divide-line border-y border-line">
            {LATER.map((key) => (
              <div key={key} className="grid gap-x-4 py-3 text-sm sm:grid-cols-[12rem_1fr]">
                <dt className="font-medium text-ink">{t.items[key].title}</dt>
                <dd className="text-ink-soft">{t.items[key].text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
