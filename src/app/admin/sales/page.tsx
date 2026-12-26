import { Barlow, Barlow_Semi_Condensed } from "next/font/google";
import { getSession } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { gatewaySlug, getBuyerConversion, getPaidSales, getSalesZones } from "@/lib/sales/paid-orders";
import { periodePrecedente, vueVentes } from "@/lib/sales/grille";
import { resolveRange } from "@/lib/dashboard/range";
import { getAdminDict } from "@/lib/i18n/admin";
import { getLocale } from "@/lib/i18n/server";
import SalesView from "./SalesView";

const texte = Barlow({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-barlow" });
const titre = Barlow_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-barlow-etroit" });

/* Cette page ne fait que CHERCHER les données et résoudre la période ; le rendu
 * vit dans SalesView. Uniquement l'argent encaissé par la passerelle : les
 * tickets créés en lot, importés ou vendus par un agent ne sont pas du revenu
 * en ligne. */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; gw?: string }>;
}) {
  const [session, locale, dict, params] = await Promise.all([
    getSession(),
    getLocale(),
    getAdminDict(),
    searchParams,
  ]);
  const now = new Date();
  const range = resolveRange(params, now);
  // Périmètre par site : un membre limité ne voit que l'argent de ses zones.
  const scope = session ? await scopeRoutersClause(session) : undefined;
  const [allSales, previous, conversion, zones] = session
    ? await Promise.all([
        getPaidSales(session.orgId, { from: range.from, to: range.to }, scope),
        getPaidSales(session.orgId, periodePrecedente(range), scope),
        getBuyerConversion(session.orgId, { from: range.from, to: range.to }, scope),
        getSalesZones(session.orgId, scope),
      ])
    : [[], [], { attempted: 0, paid: 0 }, []];
  // Filtre « caisse » par passerelle (?gw=saspay) : tout le reste de la page suit.
  const gateways = [...new Set(allSales.map((s) => s.gateway))].map((label) => ({
    label,
    slug: gatewaySlug(label),
    count: allSales.filter((s) => s.gateway === label).length,
  }));
  const gateway = gateways.find((g) => g.slug === params.gw) ?? null;
  const duFiltre = (s: { gateway: string }) => !gateway || s.gateway === gateway.label;

  return (
    <div className={`${texte.variable} ${titre.variable}`}>
      <SalesView
        vue={vueVentes({
          sales: allSales.filter(duFiltre),
          zones,
          range,
          previousCents: previous.filter(duFiltre).reduce((total, s) => total + s.priceCents, 0),
          conversion,
          gateway: gateway?.label ?? null,
          locale,
          t: dict.finance.sales,
          now,
        })}
        t={dict.finance.sales.grid}
        locale={locale}
      datePickerLabels={dict.dashboard.datePicker}
        picker={{ from: range.fromParam, to: range.toParam, activePreset: range.activePreset }}
        gateways={gateways}
        gateway={gateway?.slug ?? null}
      />
    </div>
  );
}
