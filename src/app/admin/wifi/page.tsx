import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { and, count, eq, gte, isNull, or } from "drizzle-orm";
import { buttonClass } from "@/components/ui/Button";
import { can } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { packages, routers, vouchers } from "@/lib/db/schema";
import { getDashboardData } from "@/lib/dashboard/queries";
import { getAdminDict } from "@/lib/i18n/admin";
import { HTML_LANG } from "@/lib/i18n/config";
import { getLocale } from "@/lib/i18n/server";
import { scopeRoutersClause, scopeVouchersClause } from "@/lib/org/member-sites";
import ModuleGrid from "../atelier/ModuleGrid";
import { boardText } from "../atelier/text";

export const metadata: Metadata = { title: "WiFi Zone" };

/** Espace WiFi Zone : la chaîne de vente, de la zone au paiement. */
export default async function WifiSpacePage() {
  const [session, dict, locale] = await Promise.all([getSession(), getAdminDict(), getLocale()]);
  if (!session) return null;
  const t = dict.atelier;
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const db = getDb();
  const scope = await scopeRoutersClause(session);
  const [data, [plans], [codes]] = await Promise.all([
    getDashboardData(session.orgId, { from, to: now }, scope),
    db.select({ n: count() }).from(packages).leftJoin(routers, eq(packages.routerId, routers.id))
      // Un forfait global vaut aussi pour les sites du membre.
      .where(and(eq(packages.orgId, session.orgId), scope && or(isNull(packages.routerId), scope))),
    db.select({ n: count() }).from(vouchers).where(and(eq(vouchers.orgId, session.orgId), await scopeVouchersClause(session), gte(vouchers.createdAt, from))),
  ]);
  const { kpis } = data;
  const nf = new Intl.NumberFormat(HTML_LANG[locale]);
  const chain = [
    { ...t.wifi.zones, value: nf.format(kpis.routersOnline), unit: t.wifi.of(kpis.routersTotal), href: "/admin/router", need: "routers" as const },
    { ...t.wifi.packages, value: nf.format(plans.n), unit: "", href: "/admin/packages", need: "packages" as const },
    { ...t.wifi.tickets, value: nf.format(codes.n), unit: "", href: "/admin/vouchers", need: "tickets" as const },
    { ...t.wifi.sales, value: nf.format(kpis.grossCents), unit: "XOF", href: "/admin/sales", need: undefined },
  ];

  return (
    <div className="animate-fade-in-up">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{t.wifi.title}</h1>
          <p className="mt-1 text-ink-soft">{t.wifi.intro}</p>
        </div>
        {can(session.role, "routers") && (
          <Link href="/admin/settings/router-setup?new=1" className={buttonClass()}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            {t.wifi.add}
          </Link>
        )}
      </header>

      <section aria-labelledby="wifi-chaine" className="mt-6 rounded-2xl border border-line bg-paper">
        <h2 id="wifi-chaine" className="border-b border-line px-5 py-4 font-semibold text-ink">{t.wifi.chain}</h2>
        <ol className="grid divide-line max-lg:divide-y lg:grid-cols-4 lg:divide-x">
          {chain.map((step) => {
            const allowed = !step.need || can(session.role, step.need);
            return (
              <li key={step.title} className="relative flex flex-col p-5">
                <h3 className="text-sm text-ink-soft">{step.title}</h3>
                <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-ink">
                  {step.value} {step.unit && <span className="text-sm font-medium text-ink-soft">{step.unit}</span>}
                </p>
                <p className="mt-1 text-sm text-ink-soft">{step.text}</p>
                {allowed && (
                  <Link href={step.href} className="mt-auto inline-flex min-h-11 items-center gap-1.5 self-start pt-3 text-sm font-semibold text-brand-deep hover:underline">
                    {step.cta}
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="wifi-outils" className="mt-8">
        <h2 id="wifi-outils" className="mb-3 text-lg font-semibold tracking-tight text-ink">{t.wifi.tools}</h2>
        <ModuleGrid keys={["hotspot", "tickets", "roaming", "supervision", "ai", "telegram"]} role={session.role} routerCount={kpis.routersTotal} t={boardText(t)} />
      </section>
    </div>
  );
}
