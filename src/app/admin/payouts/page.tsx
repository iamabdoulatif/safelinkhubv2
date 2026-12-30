import { listPayoutsForReview } from "@/lib/payment-gateways/payout-actions";
import { getAllPayoutHistory } from "@/lib/payment-gateways/payout-history";
import PayoutHistoryView from "@/components/admin/PayoutHistoryView";
import { formatPayoutAmount, parseTopupTarget, PAYOUT_PROVIDER_LABELS, payoutMethodLabel, type PayoutProviderId } from "@/lib/payment-gateways/payout-catalog";
import { Table, Td, Th, Tr } from "@/components/ui/Table";
import { getCommissionSettings } from "@/lib/payment-gateways/payout-commission";
import { commissionToday } from "@/lib/payment-gateways/payout-view";
import CommissionForm from "./CommissionForm";
import DecideButtons, { ResolveButtons } from "./DecideButtons";

export const dynamic = "force-dynamic";

const at = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });
const dest = (p: { provider: string; countryCode: string; operator: string; phone: string; purpose: string }) =>
  `${p.purpose === "wallet_topup" ? "↻ Recharge portefeuille — " : p.purpose === "commission" ? "Commission — " : ""}${payoutMethodLabel(p.provider, p.countryCode, p.operator)} ${p.countryCode} · ${p.phone} (${PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider})`;

/** Sur téléphone, chaque ligne s'empile : les boutons restent visibles sans faire glisser le tableau. */
const STACKED =
  "mt-3 max-md:[&_table]:block max-md:[&_tbody]:block max-md:[&_thead]:hidden max-md:[&_tr]:block max-md:[&_tr]:py-3 max-md:[&_td]:block max-md:[&_td]:h-auto max-md:[&_td]:px-4 max-md:[&_td:first-child]:pl-4 max-md:[&_td]:py-1 max-md:[&_td]:text-left";

/** File d'approbation de TOUS les retraits + historique complet du parc. Superadmin. */
export default async function PayoutsReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string; org?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const [data, history, commission] = await Promise.all([
    listPayoutsForReview(),
    getAllPayoutHistory({ group: sp.statut, orgId: sp.org, page: sp.page }),
    getCommissionSettings(),
  ]);
  if (!data || !history) return <p className="text-sm text-ink-soft">Accès réservé au superadmin.</p>;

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

      <CommissionForm key={JSON.stringify(commission)} settings={commission} today={commissionToday()} receivable={parseTopupTarget(process.env.WALLET_TOPUP_PAYOUT_TO) !== null} />

      <section>
        <h2 className="font-display text-lg font-bold text-ink">À approuver ({data.awaiting.length})</h2>
        {data.awaiting.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Aucune demande en attente.</p>
        ) : (
          <Table className={STACKED} caption="Retraits à approuver">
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
                  <Td numeric>
                    {formatPayoutAmount(p.amountFcfa, p.currency)}
                    {p.commissionFcfa > 0 && <span className="block text-xs text-ink-soft">commission {formatPayoutAmount(p.commissionFcfa, p.currency)}</span>}
                  </Td>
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

      {data.unknown.length > 0 && (
        <section>
          <h2 className="font-display text-lg font-bold text-ink">À vérifier chez le fournisseur ({data.unknown.length})</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Le fournisseur n&apos;a pas confirmé ces envois : l&apos;argent est peut-être parti. Cherchez la
            référence dans son tableau de bord, puis tranchez. L&apos;organisateur ne peut pas refaire de
            demande d&apos;ici là.
          </p>
          <Table className={STACKED} caption="Retraits à vérifier">
            <thead>
              <tr>
                <Th>Demandé</Th>
                <Th>Organisation</Th>
                <Th>Vers</Th>
                <Th numeric>Montant</Th>
                <Th>Référence et motif</Th>
                <Th>Résultat</Th>
              </tr>
            </thead>
            <tbody>
              {data.unknown.map((p) => (
                <Tr key={p.id}>
                  <Td>{at(p.createdAt)}</Td>
                  <Td>{p.orgName}</Td>
                  <Td>{dest(p)}</Td>
                  <Td numeric>{formatPayoutAmount(p.amountFcfa, p.currency)}</Td>
                  <Td>
                    <code className="text-xs">{p.id}</code>
                    {p.failureReason && <span className="block text-xs text-ink-soft">{p.failureReason}</span>}
                  </Td>
                  <Td><ResolveButtons id={p.id} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}

      <section id="historique">
        <h2 className="font-display text-lg font-bold text-ink">Historique des retraits</h2>
        <div className="mt-3">
          <PayoutHistoryView data={history} basePath="/admin/payouts" orgs={history.orgs} />
        </div>
      </section>
    </div>
  );
}
