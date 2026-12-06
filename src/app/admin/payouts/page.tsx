import { listPayoutsForReview } from "@/lib/payment-gateways/payout-actions";
import { formatPayoutAmount, PAYOUT_PROVIDER_LABELS, payoutMethodLabel, type PayoutProviderId } from "@/lib/payment-gateways/payout-catalog";
import { Table, Td, Th, Tr } from "@/components/ui/Table";
import DecideButtons from "./DecideButtons";

export const dynamic = "force-dynamic";

const at = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });
const dest = (p: { provider: string; countryCode: string; operator: string; phone: string; purpose: string }) =>
  `${p.purpose === "wallet_topup" ? "↻ Recharge portefeuille — " : ""}${payoutMethodLabel(p.provider, p.countryCode, p.operator)} ${p.countryCode} · ${p.phone} (${PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider})`;

/** File d'approbation de TOUS les retraits + derniers retraits du parc. Superadmin. */
export default async function PayoutsReviewPage() {
  const data = await listPayoutsForReview();
  if (!data) return <p className="text-sm text-ink-soft">Accès réservé au superadmin.</p>;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Retraits des organisateurs</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Toutes les demandes de retrait attendent votre décision ; le score antifraude vous éclaire.
          Une fois approuvées, elles passent en réserve (1 h si score &lt; 30, sinon 24 h, annulables
          par l&apos;organisateur) avant d&apos;être exécutées.
        </p>
      </div>

      <section>
        <h2 className="font-display text-lg font-bold text-ink">À approuver ({data.awaiting.length})</h2>
        {data.awaiting.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Aucune demande en attente.</p>
        ) : (
          <Table className="mt-3" caption="Retraits à approuver">
            <thead>
              <tr>
                <Th>Demandé</Th>
                <Th>Organisation</Th>
                <Th>Vers</Th>
                <Th numeric>Montant</Th>
                <Th>Score</Th>
                <Th>Décision</Th>
              </tr>
            </thead>
            <tbody>
              {data.awaiting.map((p) => (
                <Tr key={p.id}>
                  <Td>{at(p.createdAt)}</Td>
                  <Td>{p.orgName}</Td>
                  <Td>{dest(p)}</Td>
                  <Td numeric>{formatPayoutAmount(p.amountFcfa, p.currency)}</Td>
                  <Td>
                    <span className="font-semibold text-err">{p.riskScore}/100</span>
                    <ul className="mt-1 text-xs text-ink-soft">
                      {p.riskReasons.map((r) => <li key={r}>• {r}</li>)}
                    </ul>
                  </Td>
                  <Td><DecideButtons id={p.id} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section>
        <h2 className="font-display text-lg font-bold text-ink">Derniers retraits</h2>
        <Table className="mt-3" caption="Derniers retraits">
          <thead>
            <tr>
              <Th>Demandé</Th>
              <Th>Organisation</Th>
              <Th>Vers</Th>
              <Th numeric>Montant</Th>
              <Th>Score</Th>
              <Th>Statut</Th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map((p) => (
              <Tr key={p.id}>
                <Td>{at(p.createdAt)}</Td>
                <Td>{p.orgName}</Td>
                <Td>{dest(p)}</Td>
                <Td numeric>{formatPayoutAmount(p.amountFcfa, p.currency)}</Td>
                <Td>{p.riskScore ?? "—"}</Td>
                <Td>
                  {p.status}
                  {p.status === "scheduled" && p.releaseAt && <span className="block text-xs text-ink-soft">à partir du {at(p.releaseAt)}</span>}
                  {p.failureReason && <span className="block text-xs text-ink-soft">{p.failureReason}</span>}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </section>
    </div>
  );
}
