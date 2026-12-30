import Link from "next/link";
import { Table, Td, Th, Tr } from "@/components/ui/Table";
import {
  formatPayoutAmount,
  PAYOUT_PROVIDER_LABELS,
  payoutMethodLabel,
  type PayoutProviderId,
} from "@/lib/payment-gateways/payout-catalog";
import { PAYOUT_STATUS, PAYOUT_STATUS_GROUPS, type PayoutHistory } from "@/lib/payment-gateways/payout-history";

const at = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });
const xof = (n: number) => `${new Intl.NumberFormat("fr-FR").format(n)} XOF`;

/**
 * Historique paginé des retraits — même vue pour l'organisation (sa seule org)
 * et le superadmin (`orgs` fourni → colonne et filtre Organisation, score).
 * Filtres en GET : l'URL se partage et le bouton retour fonctionne.
 */
export default function PayoutHistoryView({
  data,
  basePath,
  orgs,
}: {
  data: PayoutHistory;
  basePath: string;
  orgs?: { id: string; name: string }[];
}) {
  const superadmin = Boolean(orgs);
  const href = (page: number) => {
    const q = new URLSearchParams();
    if (data.group) q.set("statut", data.group);
    if (data.orgId && superadmin) q.set("org", data.orgId);
    if (page > 1) q.set("page", String(page));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  return (
    <div>
      <form method="get" action={basePath} className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-ink-soft">
          Statut
          <select name="statut" defaultValue={data.group ?? ""} className="field mt-1 block">
            <option value="">Tous</option>
            {Object.entries(PAYOUT_STATUS_GROUPS).map(([k, g]) => (
              <option key={k} value={k}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        {orgs ? (
          <label className="text-sm text-ink-soft">
            Organisation
            <select name="org" defaultValue={data.orgId ?? ""} className="field mt-1 block">
              <option value="">Toutes</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="submit" className="btn btn-sm btn-secondary">
          Filtrer
        </button>
        <p className="ml-auto text-sm text-ink-soft">
          {data.total} retrait{data.total > 1 ? "s" : ""} · <span className="font-semibold text-ok">{xof(data.paidAmount)} versés</span>
        </p>
      </form>

      {data.rows.length === 0 ? (
        <p className="mt-4 rounded-xl border border-line bg-paper px-4 py-6 text-center text-sm text-ink-soft">
          Aucun retrait pour ces filtres.
        </p>
      ) : (
        <Table className="mt-4" caption="Historique des retraits" scrollLabel="Historique des retraits">
          <thead>
            <tr>
              <Th>Date</Th>
              {superadmin ? <Th>Organisation</Th> : null}
              <Th>Vers</Th>
              <Th numeric>Montant</Th>
              <Th numeric>Frais</Th>
              {superadmin ? <Th numeric>Score</Th> : null}
              <Th>Statut</Th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((p) => {
              const st = PAYOUT_STATUS[p.status] ?? { label: p.status, cls: "text-ink-soft" };
              return (
                <Tr key={p.id}>
                  <Td>{at(p.createdAt)}</Td>
                  {superadmin ? (
                    <Td>
                      <Link href={`${basePath}?org=${p.orgId}`} className="underline">
                        {p.orgName}
                      </Link>
                    </Td>
                  ) : null}
                  <Td>
                    {p.purpose === "commission"
                      ? "Commission SafeLinkHub"
                      : p.purpose === "wallet_topup"
                      ? "Recharge portefeuille SafeLinkHub"
                      : `${payoutMethodLabel(p.provider, p.countryCode, p.operator)} · ${p.phone}`}
                    <span className="block text-xs text-ink-soft">
                      via {PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider} · {p.countryCode}
                    </span>
                  </Td>
                  <Td numeric>
                    {formatPayoutAmount(p.amountFcfa, p.currency)}
                    {p.commissionFcfa > 0 && <span className="block text-xs text-ink-soft">commission {formatPayoutAmount(p.commissionFcfa, p.currency)}</span>}
                  </Td>
                  <Td numeric>{p.feeFcfa !== null ? formatPayoutAmount(p.feeFcfa, p.currency) : "—"}</Td>
                  {superadmin ? <Td numeric>{p.riskScore ?? "—"}</Td> : null}
                  <Td>
                    <span className={st.cls}>{st.label}</span>
                    {p.status === "scheduled" && p.releaseAt ? (
                      <span className="block text-xs text-ink-soft">à partir du {at(p.releaseAt)}</span>
                    ) : null}
                    {p.failureReason ? <span className="block text-xs text-ink-soft">{p.failureReason}</span> : null}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {data.pages > 1 ? (
        <nav aria-label="Pages de l'historique" className="mt-4 flex items-center justify-between text-sm">
          {data.page > 1 ? (
            <Link href={href(data.page - 1)} className="btn btn-sm btn-secondary">
              ← Plus récents
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink-soft">
            Page {data.page} / {data.pages}
          </span>
          {data.page < data.pages ? (
            <Link href={href(data.page + 1)} className="btn btn-sm btn-secondary">
              Plus anciens →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
