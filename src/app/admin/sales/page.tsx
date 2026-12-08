import { getSession } from "@/lib/auth/session";
import { gatewaySlug, getBuyerConversion, getPaidSales } from "@/lib/sales/paid-orders";
import { revenuParZone } from "@/lib/sales/par-zone";
import { salesCsv, summarizeSales } from "@/lib/sales/summary";
import { resolveRange } from "@/lib/dashboard/range";
import { getAdminDict } from "@/lib/i18n/admin";
import { getLocale } from "@/lib/i18n/server";
import SalesView from "./SalesView";

/* Cette page ne fait que CHERCHER les données et résoudre la période ; le rendu
 * vit dans SalesView. Uniquement l'argent encaissé par la passerelle : les
 * tickets créés en lot, importés ou vendus par un agent ne sont pas du revenu
 * en ligne. */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; page?: string; gw?: string }>;
}) {
  const [session, locale, dict, params] = await Promise.all([
    getSession(),
    getLocale(),
    getAdminDict(),
    searchParams,
  ]);
  const now = new Date();
  const range = resolveRange(params, now);
  const [allSales, conversion] = session
    ? await Promise.all([
        getPaidSales(session.orgId, { from: range.from, to: range.to }),
        getBuyerConversion(session.orgId, { from: range.from, to: range.to }),
      ])
    : [[], { attempted: 0, paid: 0 }];
  // Filtre « caisse » par passerelle (?gw=saspay) : tout le reste de la page suit.
  const gateways = [...new Set(allSales.map((s) => s.gateway))].map((label) => ({
    label,
    slug: gatewaySlug(label),
    count: allSales.filter((s) => s.gateway === label).length,
  }));
  const gw = gateways.some((g) => g.slug === params.gw) ? params.gw! : null;
  const sales = gw ? allSales.filter((s) => gatewaySlug(s.gateway) === gw) : allSales;

  // Export sans aller-retour serveur : un lien data: vers le CSV de la période.
  // BOM UTF-8 pour qu'Excel lise les accents.
  const csvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${salesCsv(sales)}`)}`;

  return (
    <SalesView
      t={dict.finance.sales}
      locale={locale}
      sales={sales}
      summary={summarizeSales(sales, range, now)}
      zones={revenuParZone(sales)}
      picker={{ from: range.fromParam, to: range.toParam, activePreset: range.activePreset }}
      page={Number(params.page) || 1}
      gateways={gateways}
      gateway={gw}
      conversion={conversion}
      csvHref={csvHref}
    />
  );
}
