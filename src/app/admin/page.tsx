import { Suspense } from "react";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { getDashboardData } from "@/lib/dashboard/queries";
import { getNetworkNow } from "@/lib/dashboard/reseau";
import { resolveRange } from "@/lib/dashboard/range";
import { getMonthlySeries } from "@/lib/dashboard/monthly";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { getSafecoinReport } from "@/lib/safecoin/queries";
import { getAccountsByCountry } from "@/lib/dashboard/geography";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { listPaymentGateways } from "@/lib/payment-gateways/actions";
import { MERCHANT_ORDER } from "@/lib/payment-gateways/providers";
import { resellerState } from "@/lib/billing/reseller";
import GatewayFees from "./GatewayFees";
import DashboardView, { type QuickAction } from "./DashboardView";
import { getAdminDict } from "@/lib/i18n/admin";
import { getLocale } from "@/lib/i18n/server";
import { HTML_LANG } from "@/lib/i18n/config";

/* Cette page ne fait plus que CHERCHER les données et résoudre la période.
 * Tout le rendu vit dans DashboardView, qui ne connaît ni base ni session —
 * c'est ce qui permet de l'inspecter visuellement sans se connecter à /admin. */

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getSession();
  const params = await searchParams;

  const now = new Date();
  const range = resolveRange(params, now);
  const { from, to: toEnd, activePreset } = range;
  const fromParam = range.fromParam;
  const toParamStr = range.toParam;

  /* Les deux lectures sont indépendantes : la première suit la période du
     sélecteur, la seconde regarde toujours les six derniers mois. */
  // Périmètre par site : le compte/la courbe routeurs ne portent que sur les
  // agences du membre restreint (undefined = non restreint).
  const routerScope = session ? await scopeRoutersClause(session) : undefined;
  const [data, monthly, network] = session
    ? await Promise.all([
        getDashboardData(session.orgId, { from, to: toEnd }, routerScope),
        getMonthlySeries(session.orgId, now, undefined, routerScope),
        // Un relevé illisible ne doit pas priver de tout le tableau de bord.
        getNetworkNow(session.orgId, now, routerScope).catch((e) => {
          console.error("[tableau-de-bord] état du réseau illisible", e);
          return null;
        }),
      ])
    : [null, null, null];
  // Réservé au superadmin : la répartition porte sur TOUS les comptes du SaaS,
  // pas sur ceux d'une organisation. L'exposer à un admin ordinaire lui
  // montrerait le portefeuille clients de la plateforme.
  const superadmin = Boolean(session && isSuperAdmin(session.role));
  const [safecoin, countries] = await Promise.all([
    superadmin ? getSafecoinReport({ from, to: toEnd }) : null,
    superadmin ? getAccountsByCountry() : [],
  ]);

  // Tolérant au schéma en retard : sans les colonnes, personne n'est revendeur
  // et le bandeau ne s'affiche pas — jamais l'inverse.
  const [orgRow] = session
    ? await getDb()
        .select({
          accountType: organizations.accountType,
          resellerActivatedAt: organizations.resellerActivatedAt,
          resellerExpiresAt: organizations.resellerExpiresAt,
          resellerQuotaUsed: organizations.resellerQuotaUsed,
        })
        .from(organizations)
        .where(eq(organizations.id, session.orgId))
        .limit(1)
        .catch(() => [])
    : [];

  // Raccourcis filtrés par capacité, comme la barre latérale : un raccourci
  // qui mène à « accès refusé » apprend à se méfier de tous les autres.
  const quickActions = (
    [
      ["router", "routers"],
      ["packages", "packages"],
      ["expense", "billing"],
      ["members", "members"],
    ] as const
  )
    .filter(([, need]) => can(session?.role, need))
    .map(([key]) => key satisfies QuickAction);

  // Les passerelles, dans toutes les organisations, même sans aucune clé : seuls
  // les rôles qui peuvent les régler les voient (même garde que l'enregistrement).
  const active = can(session?.role, "settings")
    ? new Set((await listPaymentGateways()).filter((g) => g.enabled).map((g) => g.provider))
    : null;
  const gateways = active ? MERCHANT_ORDER.map((provider) => ({ provider, enabled: active.has(provider) })) : [];

  const [locale, adminDict] = await Promise.all([getLocale(), getAdminDict()]);
  const fmt = new Intl.DateTimeFormat(HTML_LANG[locale], { dateStyle: "medium" });

  return (
    <DashboardView
      kpis={data?.kpis ?? null}
      network={network}
      now={now.getTime()}
      monthly={monthly}
      daily={data?.daily ?? []}
      recentSales={data?.recentSales ?? []}
      safecoin={
        safecoin
          ? { rateFcfaPerSc: safecoin.rateFcfaPerSc, kpis: safecoin.kpis }
          : null
      }
      countries={countries}
      reseller={orgRow ? resellerState(orgRow) : null}
      rangeLabel={`${fmt.format(from)} – ${fmt.format(toEnd)}`}
      picker={{ from: fromParam, to: toParamStr, activePreset }}
      quickActions={quickActions}
      gateways={gateways}
      fees={
        active && session ? (
          <Suspense fallback={null}>
            <GatewayFees orgId={session.orgId} t={adminDict.dashboard.fees} locale={locale} />
          </Suspense>
        ) : null
      }
      t={adminDict.dashboard}
      locale={locale}
    />
  );
}
