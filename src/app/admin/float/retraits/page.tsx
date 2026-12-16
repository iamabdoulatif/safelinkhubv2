import Link from "next/link";
import PayoutHistoryView from "@/components/admin/PayoutHistoryView";
import { getOrgPayoutHistory } from "@/lib/payment-gateways/payout-history";

export const dynamic = "force-dynamic";

/** Historique complet des retraits de l'organisation (capacité « billing »). */
export default async function OrgPayoutHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const data = await getOrgPayoutHistory({ group: sp.statut, page: sp.page });
  if (!data) return <p className="text-sm text-ink-soft">Accès réservé aux responsables financiers de l&apos;organisation.</p>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href="/admin/float#retrait" className="text-sm text-ink-soft underline">
          ← Solde flottant
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Historique des retraits</h1>
        <p className="mt-1 text-sm text-ink-soft">Tous les retraits demandés par votre organisation, du plus récent au plus ancien.</p>
      </div>
      <PayoutHistoryView data={data} basePath="/admin/float/retraits" />
    </div>
  );
}
