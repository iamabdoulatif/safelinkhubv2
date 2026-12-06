import { ArrowUpFromLine, TriangleAlert } from "lucide-react";
import { getPayoutPanel } from "@/lib/payment-gateways/payout-actions";
import { PAYOUT_OPERATORS } from "@/lib/payment-gateways/geniuspay-payout";
import { Table, Th, Tr, Td } from "@/components/ui/Table";
import PayoutForm from "./PayoutForm";
import CancelPayoutButton from "./CancelPayoutButton";

const at = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });

const fcfa = (n: number) => `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} FCFA`;

const STATUS: Record<string, { label: string; cls: string }> = {
  awaiting_approval: { label: "En vérification", cls: "text-warn" },
  scheduled: { label: "Programmé", cls: "text-ink" },
  rejected: { label: "Refusé", cls: "text-err" },
  submitting: { label: "Envoi…", cls: "text-ink-soft" },
  pending: { label: "En cours", cls: "text-ink-soft" },
  processing: { label: "En cours", cls: "text-ink-soft" },
  succeeded: { label: "Versé", cls: "text-ok" },
  failed: { label: "Échoué (recrédité)", cls: "text-err" },
  cancelled: { label: "Annulé", cls: "text-err" },
  reversed: { label: "Annulé (reversé)", cls: "text-err" },
  unknown: { label: "À vérifier dans GeniusPay", cls: "text-warn" },
};

/** Section « Retrait des gains » (GeniusPay Payouts). Admins seulement. */
export default async function PayoutSection() {
  const panel = await getPayoutPanel();
  if (!panel) return null; // pas la capacité « billing »

  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <ArrowUpFromLine aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Retrait des gains</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Envoyez l&apos;argent de votre wallet payout GeniusPay vers votre mobile money. Les fonds
        partent de VOTRE compte GeniusPay : SafeLinkHub ne fait que transmettre la demande.
      </p>

      {!panel.configured ? (
        <p className="mt-3 border border-line bg-clay px-4 py-3 text-sm text-ink rounded-xl">
          Ajoutez votre <strong>clé Payout</strong> (<code>pk_payout_…</code>, dash.geniuspay.ci → Payout)
          dans la carte Genius Pay ci-dessus pour retirer vos gains d&apos;ici.
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_2fr]">
            <div className="border border-ok bg-ok/5 p-4 rounded-xl">
              <p className="font-mono text-xs font-bold uppercase tracking-widest text-ok">Wallet payout</p>
              <p className="mt-2 font-display text-2xl font-extrabold text-ink">
                {panel.available !== null ? fcfa(panel.available) : "—"}
              </p>
              {panel.balanceError ? (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-warn">
                  <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" /> {panel.balanceError}
                </p>
              ) : (
                <p className="mt-1 text-xs text-ink-soft">
                  Alimenté depuis votre tableau de bord GeniusPay, ou par vos ventes si l&apos;option
                  « Verser mes ventes… » est cochée ci-dessus. Les frais de retrait sont déduits par GeniusPay.
                </p>
              )}
            </div>
            {panel.mfaEnabled ? (
              <PayoutForm operators={PAYOUT_OPERATORS.map((o) => ({ id: o.id, label: o.label }))} />
            ) : (
              <div className="border border-warn bg-warn/10 p-4 text-sm text-ink rounded-xl">
                <p className="font-semibold">Double authentification requise</p>
                <p className="mt-1">
                  Pour protéger vos gains, chaque retrait se confirme avec un code de votre application
                  d&apos;authentification. Activez-la dans{" "}
                  <a href="/admin/profile" className="underline">Profil → Sécurité</a>, puis revenez ici.
                </p>
              </div>
            )}
          </div>

          {panel.payouts.length > 0 && (
            <Table className="mt-4" caption="Derniers retraits">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Vers</Th>
                  <Th numeric>Montant</Th>
                  <Th numeric>Frais</Th>
                  <Th>Statut</Th>
                </tr>
              </thead>
              <tbody>
                {panel.payouts.map((p) => {
                  const st = STATUS[p.status] ?? { label: p.status, cls: "text-ink-soft" };
                  return (
                    <Tr key={p.id}>
                      <Td>{at(p.createdAt)}</Td>
                      <Td>
                        {PAYOUT_OPERATORS.find((o) => o.id === p.operator)?.label ?? p.operator} · {p.phone}
                      </Td>
                      <Td numeric>{fcfa(p.amountFcfa)}</Td>
                      <Td numeric>{p.feeFcfa !== null ? fcfa(p.feeFcfa) : "—"}</Td>
                      <Td>
                        <span className={st.cls}>{st.label}</span>
                        {p.status === "scheduled" && p.releaseAt && (
                          <span className="block text-xs text-ink-soft">à partir du {at(p.releaseAt)}</span>
                        )}
                        {p.failureReason && <span className="block text-xs text-ink-soft">{p.failureReason}</span>}
                        {(p.status === "scheduled" || p.status === "awaiting_approval") && <CancelPayoutButton id={p.id} />}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </>
      )}
    </section>
  );
}
