import { and, eq, sql } from "drizzle-orm";
import { ChevronRight, CreditCard } from "lucide-react";
import { getDb } from "@/lib/db";
import { orgPayouts } from "@/lib/db/schema";
import ScrollToPayout from "./ScrollToPayout";

/**
 * Ligne « Mes comptes de retrait » : mène au formulaire de retrait plus bas.
 * Pas de « Retrait Express / Standard » ici : l'API GeniusPay ne permet de
 * retirer que depuis le wallet payout (POST /v2/payouts, revérifié le
 * 30/12/2026), et une option qui renvoie vers leur site n'a pas sa place.
 */
export default async function PayoutAccountsRow({ orgId }: { orgId: string }) {
  // « Comptes de retrait » = destinations déjà payées avec succès depuis le
  // SaaS (pas de carnet d'adresses séparé : chaque retrait porte la sienne).
  const [row] = await getDb()
    .select({ n: sql<number>`count(distinct (${orgPayouts.provider}, ${orgPayouts.operator}, ${orgPayouts.phone}))::int` })
    .from(orgPayouts)
    .where(and(eq(orgPayouts.orgId, orgId), eq(orgPayouts.status, "succeeded"), eq(orgPayouts.purpose, "withdrawal")));
  const accounts = row?.n ?? 0;

  return (
    <ScrollToPayout className="group mt-4 block w-full">
      <span className="flex min-h-16 items-center gap-4 rounded-xl border border-line bg-paper px-4 py-3 transition-colors group-hover:border-ink">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-clay text-ink">
          <CreditCard className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block font-display text-base font-bold text-ink">Mes comptes de retrait</span>
          <span className="block text-sm text-ink-soft">
            {accounts > 0
              ? `${accounts} compte${accounts > 1 ? "s" : ""} actif${accounts > 1 ? "s" : ""} · gérer ou ajouter`
              : "Aucun compte encore · ajouter"}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-soft" />
      </span>
    </ScrollToPayout>
  );
}
