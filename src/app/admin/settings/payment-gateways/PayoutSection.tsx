import { ArrowUpFromLine } from "lucide-react";
import { getPayoutPanel, type PayoutPanel, type PayoutRow } from "@/lib/payment-gateways/payout-actions";
import { formatPayoutAmount, PAYOUT_PROVIDER_LABELS, payoutMethodLabel } from "@/lib/payment-gateways/payout-catalog";
import { PAYOUT_STATUS as STATUS } from "@/lib/payment-gateways/payout-history";
import { BLOCKING_PAYOUTS, TRACKED_PAYOUTS } from "@/lib/payment-gateways/payout-view";
import OperatorLogo from "./OperatorLogo";
import PayoutForm from "./PayoutForm";
import PayoutTracker from "./PayoutTracker";

const day = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Africa/Abidjan" });

/**
 * Section « Retirer mes gains » (GeniusPay, PawaPay, SasPay, Paystack, FeexPay).
 * Un retrait en cours prend la place du formulaire : le serveur n'en accepte
 * qu'un à la fois. Admins seulement.
 */
export default async function PayoutSection() {
  const panel = await getPayoutPanel();
  if (!panel) return null; // pas la capacité « billing »
  const payouts = panel.configured ? panel.payouts : [];
  const tracked = payouts.filter((p) => TRACKED_PAYOUTS.has(p.status));
  const blocked = payouts.some((p) => BLOCKING_PAYOUTS.includes(p.status));
  const past = payouts.filter((p) => !TRACKED_PAYOUTS.has(p.status)).slice(0, 5);

  return (
    <section id="retrait" className="mt-8 scroll-mt-24">
      <div className="flex items-center gap-2">
        <ArrowUpFromLine aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Retirer mes gains</h2>
      </div>
      <p className="mt-1 max-w-[65ch] text-sm text-ink-soft">
        L&apos;argent part de VOTRE compte chez le fournisseur de paiement et arrive sur votre mobile
        money ou votre carte Djamo. SafeLinkHub ne fait que transmettre la demande.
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
          {tracked.length > 0 && (
            <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-4">
                {tracked.map((p) => (
                  <PayoutTracker key={p.id} payout={p} />
                ))}
                {blocked && (
                  <p className="text-sm text-ink-soft">
                    Un seul retrait à la fois : le prochain sera possible quand celui-ci sera parti ou annulé.
                  </p>
                )}
              </div>
              <PastPayouts rows={past} />
            </div>
          )}

          {!panel.mfaEnabled ? (
            <div className="mt-4 rounded-2xl border border-warn bg-warn/10 p-4 text-sm text-ink sm:p-6">
              <p className="font-semibold">Double authentification requise</p>
              <p className="mt-1">
                Pour protéger vos gains, chaque retrait se confirme avec un code de votre application
                d&apos;authentification. Activez-la dans{" "}
                <a href="/admin/profile" className="underline">Profil → Sécurité</a>, puis revenez ici.
              </p>
              <Balances providers={panel.providers} />
            </div>
          ) : blocked ? (
            <Balances providers={panel.providers} />
          ) : (
            <PayoutForm
              providers={panel.providers}
              topupProviders={panel.topupProviders}
              topupTo={panel.topupTo}
              commissionBps={panel.commissionBps}
              fees={panel.fees}
              accounts={panel.accounts}
            />
          )}

          {tracked.length === 0 && past.length > 0 && (
            <div className="mt-4">
              <PastPayouts rows={past} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Soldes en une ligne, quand le formulaire (qui les porte) n'est pas affiché. */
function Balances({ providers }: { providers: Extract<PayoutPanel, { configured: true }>["providers"] }) {
  return (
    <p className="mt-3 text-sm text-ink">
      Soldes de retrait :{" "}
      {providers
        .map((p) => `${PAYOUT_PROVIDER_LABELS[p.provider]} ${p.balances.length ? p.balances.map((b) => `${b.label ? `${b.label} ` : ""}${formatPayoutAmount(Math.floor(b.amount), b.currency)}`).join(", ") : "non lu"}`)
        .join(" · ")}
    </p>
  );
}

function PastPayouts({ rows }: { rows: PayoutRow[] }) {
  return (
    <div className="rounded-2xl border border-line bg-paper p-4 sm:px-6 sm:py-5">
      <h3 className="text-lg font-semibold text-ink">Derniers retraits</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-ink-soft">Aucun retrait terminé pour l&apos;instant.</p>
      ) : (
        <ul className="mt-2">
          {rows.map((p) => {
            const st = STATUS[p.status] ?? { label: p.status, cls: "text-ink-soft" };
            const topup = p.purpose === "wallet_topup";
            return (
              <li key={p.id} className="flex items-center gap-3 border-t border-line py-3">
                <OperatorLogo method={topup ? "wallet" : p.operator} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-3 text-sm font-semibold tabular-nums text-ink">
                    <span>{formatPayoutAmount(p.amountFcfa, p.currency)}</span>
                    <span className={st.cls}>{st.label}</span>
                  </div>
                  <p className="text-xs text-ink-soft">
                    {day(p.createdAt)} · {topup ? "Portefeuille SafeLinkHub" : payoutMethodLabel(p.provider, p.countryCode, p.operator)}
                    {p.feeFcfa !== null && ` · frais ${formatPayoutAmount(p.feeFcfa, p.currency)}`}
                    {p.commissionFcfa > 0 && ` · commission ${formatPayoutAmount(p.commissionFcfa, p.currency)}`}
                  </p>
                  {p.failureReason && <p className="text-xs text-ink-soft">{p.failureReason}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <a href="/admin/float/retraits" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-ink underline">
        Voir tout l&apos;historique
      </a>
    </div>
  );
}
