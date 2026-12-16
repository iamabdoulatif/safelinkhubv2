import { and, eq, sql } from "drizzle-orm";
import { ChevronRight, CreditCard, ExternalLink, Zap, ArrowUpFromLine } from "lucide-react";
import { getDb } from "@/lib/db";
import { orgPayouts } from "@/lib/db/schema";
import ScrollToPayout from "./ScrollToPayout";

/**
 * Les deux retraits du tableau de bord GeniusPay, reproduits tels quels :
 *  • Express  — immédiat, 1 % de frais, depuis le wallet « collecté » ;
 *  • Standard — sans frais, depuis le wallet « disponible ».
 * L'API GeniusPay ne les expose PAS (seul POST /v2/payouts, depuis le wallet
 * payout ; /v2/withdrawals, /cashouts, /settlements… = 404, vérifié le
 * 07/12/2026). On affiche donc le solde réel de chaque wallet (GET
 * /v2/balance) et le retrait lui-même se fait sur dash.geniuspay.ci.
 * ponytail: lien vers l'accueil du tableau de bord ; brancher l'API dès que
 * GeniusPay publie ses retraits Express/Standard.
 */
const GENIUS_DASHBOARD_URL = "https://dash.geniuspay.ci";

function fcfa(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} XOF`;
}

function Row({
  icon,
  title,
  subtitle,
  amount,
  accent,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  amount?: string;
  accent?: boolean;
}) {
  return (
    <span className="flex min-h-16 items-center gap-4 rounded-xl border border-line bg-paper px-4 py-3 transition-colors group-hover:border-ink">
      <span
        aria-hidden="true"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${accent ? "bg-brand text-slate-deep" : "bg-clay text-ink"}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block font-display text-base font-bold text-ink">{title}</span>
        <span className="block text-sm text-ink-soft">{subtitle}</span>
      </span>
      {amount ? <span className="shrink-0 font-display text-base font-bold tabular-nums text-ink">{amount}</span> : null}
      <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-soft" />
    </span>
  );
}

export default async function GeniusWithdrawChoices({
  orgId,
  collected,
  available,
}: {
  orgId: string;
  collected: number | null;
  available: number | null;
}) {
  // « Comptes de retrait » = destinations déjà payées avec succès depuis le
  // SaaS (pas de carnet d'adresses séparé : chaque retrait porte la sienne).
  const [row] = await getDb()
    .select({ n: sql<number>`count(distinct (${orgPayouts.provider}, ${orgPayouts.operator}, ${orgPayouts.phone}))::int` })
    .from(orgPayouts)
    .where(and(eq(orgPayouts.orgId, orgId), eq(orgPayouts.status, "succeeded")));
  const accounts = row?.n ?? 0;
  const icon = "h-5 w-5";

  return (
    <div className="mt-4 space-y-3">
      <a href={GENIUS_DASHBOARD_URL} target="_blank" rel="noopener noreferrer" className="group block">
        <Row
          icon={<Zap className={icon} />}
          title="Retrait Express"
          subtitle="Immédiat · 1 % de frais · wallet collecté"
          amount={collected === null ? undefined : fcfa(collected)}
        />
      </a>
      <a href={GENIUS_DASHBOARD_URL} target="_blank" rel="noopener noreferrer" className="group block">
        <Row
          accent
          icon={<ArrowUpFromLine className={icon} />}
          title="Retrait Standard"
          subtitle="Sans frais · wallet disponible"
          amount={available === null ? undefined : fcfa(available)}
        />
      </a>
      <ScrollToPayout className="group block w-full">
        <Row
          icon={<CreditCard className={icon} />}
          title="Mes comptes de retrait"
          subtitle={
            accounts > 0
              ? `${accounts} compte${accounts > 1 ? "s" : ""} actif${accounts > 1 ? "s" : ""} · gérer ou ajouter`
              : "Aucun compte encore · ajouter"
          }
        />
      </ScrollToPayout>
      <p className="flex items-center gap-1.5 text-xs text-ink-soft">
        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        Express et Standard s&apos;effectuent sur votre tableau de bord GeniusPay (dash.geniuspay.ci) : GeniusPay ne les
        ouvre pas encore aux applications partenaires.
      </p>
    </div>
  );
}
