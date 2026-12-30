import { ArrowUpFromLine, TriangleAlert } from "lucide-react";
import { getPayoutPanel } from "@/lib/payment-gateways/payout-actions";
import {
  formatPayoutAmount,
  PAYOUT_PROVIDER_LABELS,
  payoutMethodLabel,
  type PayoutProviderId,
} from "@/lib/payment-gateways/payout-catalog";
import { Table, Th, Tr, Td } from "@/components/ui/Table";
import { PAYOUT_STATUS as STATUS } from "@/lib/payment-gateways/payout-history";
import PayoutForm from "./PayoutForm";
import CancelPayoutButton from "./CancelPayoutButton";

const at = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });


/** Section « Retrait des gains » (GeniusPay, PawaPay, SasPay, Paystack, FeexPay). Admins seulement. */
export default async function PayoutSection() {
  const panel = await getPayoutPanel();
  if (!panel) return null; // pas la capacité « billing »

  return (
    <section id="retrait" className="mt-8 scroll-mt-24">
      <div className="flex items-center gap-2">
        <ArrowUpFromLine aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Retrait des gains</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Envoyez l&apos;argent de votre compte de paiement vers un mobile money ou une carte Djamo,
        dans les pays couverts par le fournisseur choisi. Les fonds partent de VOTRE compte chez le
        fournisseur : SafeLinkHub ne fait que transmettre la demande.
      </p>

      {!panel.configured ? (
        <div className="mt-3 border border-brand bg-paper p-4 text-sm text-ink rounded-xl">
          <p className="font-semibold">Deux étapes avant votre premier retrait :</p>
          <ol className="mt-3 space-y-3">
            <li className="flex gap-3">
              <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-slate-deep">1</span>
              <span>
                Ajoutez une <strong>clé de retrait (payout)</strong> sur la carte de votre fournisseur —
                pour Genius Pay, la clé <code>pk_payout_…</code> de dash.geniuspay.ci → Payout — puis
                cliquez sur Enregistrer.{" "}
                <a href="/admin/settings/payment-gateways#passerelle-genius_pay" className="underline">Aller à la carte Genius Pay</a>
              </span>
            </li>
            <li className="flex gap-3">
              <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-slate-deep">2</span>
              <span>
                {panel.mfaEnabled ? (
                  <>Double authentification : <strong className="text-ok">déjà activée</strong>.</>
                ) : (
                  <>
                    Activez la <strong>double authentification</strong> : chaque retrait se confirme avec
                    un code de votre application.{" "}
                    <a href="/admin/profile" className="underline">Profil → Sécurité</a>
                  </>
                )}
              </span>
            </li>
          </ol>
          <p className="mt-3 text-xs text-ink-soft">
            Le formulaire de retrait (fournisseur, pays, Orange Money, MTN, Moov, Wave, carte Djamo…)
            apparaîtra ici dès que la clé sera enregistrée. Avec Genius Pay, le wallet payout ne se
            remplit qu&apos;avec les ventes marquées « payout » : cochez aussi « Verser mes ventes
            directement dans mon wallet de retrait ».
          </p>
        </div>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_2fr]">
            <div className="space-y-3">
              {panel.providers.map((p) => (
                <div key={p.provider} className="border border-ok bg-ok/5 p-4 rounded-xl">
                  <p className="font-mono text-xs font-bold uppercase tracking-widest text-ok">
                    Solde {PAYOUT_PROVIDER_LABELS[p.provider]}
                  </p>
                  {p.balances.length ? (
                    p.balances.map((b) => (
                      <p key={b.label ?? b.currency} className="mt-1 font-display text-xl font-extrabold text-ink">
                        {b.label ? <span className="mr-2 text-xs font-bold text-ink-soft">{b.label}</span> : null}
                        {formatPayoutAmount(Math.round(b.amount), b.currency)}
                        {b.pending ? (
                          <span className="block text-xs font-normal text-ink-soft">
                            En attente : {formatPayoutAmount(Math.round(b.pending), b.currency)}
                          </span>
                        ) : null}
                      </p>
                    ))
                  ) : (
                    <p className="mt-1 font-display text-xl font-extrabold text-ink">—</p>
                  )}
                  {p.error ? (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-warn">
                      <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" /> {p.error}
                    </p>
                  ) : (
                    p.provider === "feexpay" ? (
                      <p className="mt-1 text-xs text-ink-soft">
                        Un solde par opérateur : un retrait Wave ne puise que dans vos ventes Wave, frais compris.
                      </p>
                    ) : p.provider === "genius_pay" && (
                      <p className="mt-1 text-xs text-ink-soft">
                        Wallet payout : alimenté depuis votre tableau de bord GeniusPay, ou par vos ventes si
                        l&apos;option « Verser mes ventes… » est cochée ci-dessus.
                      </p>
                    )
                  )}
                </div>
              ))}
            </div>
            {panel.mfaEnabled ? (
              <PayoutForm providers={panel.providers.map((p) => p.provider)} topupProviders={panel.topupProviders} />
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
                        {p.purpose === "wallet_topup"
                          ? "Recharge portefeuille SafeLinkHub"
                          : `${payoutMethodLabel(p.provider, p.countryCode, p.operator)} · ${p.phone}`}
                        <span className="block text-xs text-ink-soft">
                          via {PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider}
                        </span>
                      </Td>
                      <Td numeric>{formatPayoutAmount(p.amountFcfa, p.currency)}</Td>
                      <Td numeric>{p.feeFcfa !== null ? formatPayoutAmount(p.feeFcfa, p.currency) : "—"}</Td>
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
          <a href="/admin/float/retraits" className="mt-3 inline-block text-sm font-semibold text-ink underline">
            Voir tout l&apos;historique des retraits →
          </a>
        </>
      )}
    </section>
  );
}
