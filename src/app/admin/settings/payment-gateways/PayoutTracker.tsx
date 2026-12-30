import { Check, Clock, TriangleAlert } from "lucide-react";
import type { PayoutRow } from "@/lib/payment-gateways/payout-actions";
import { formatPayoutAmount, payoutMethodLabel, PAYOUT_PROVIDER_LABELS, type PayoutProviderId } from "@/lib/payment-gateways/payout-catalog";
import { formatPayoutPhone, payoutDial, payoutSteps, type PayoutStep } from "@/lib/payment-gateways/payout-view";
import CancelPayoutButton from "./CancelPayoutButton";
import OperatorLogo from "./OperatorLogo";
import TrackerFocus from "./TrackerFocus";

const DOT: Record<PayoutStep["state"], string> = {
  done: "border-slate-deep bg-slate-deep text-white",
  now: "border-slate-deep bg-brand text-slate-deep",
  warn: "border-warn bg-warn text-white",
  todo: "border-line-strong bg-paper text-transparent",
};
const SAY: Record<PayoutStep["state"], string> = { done: "Fait", now: "En cours", warn: "À vérifier", todo: "À venir" };

/** Retrait en cours, de la demande à la réception. Relu chaque minute avec la page (BalanceSync). */
export default function PayoutTracker({ payout: p }: { payout: PayoutRow }) {
  const topup = p.purpose === "wallet_topup";
  const steps = payoutSteps(p, new Date());
  return (
    <TrackerFocus>
      <article className="rounded-2xl border border-line bg-paper p-4 sm:p-6">
        <div className="flex items-center gap-3.5">
          <OperatorLogo method={topup ? "wallet" : p.operator} size={48} />
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-ink">
              {formatPayoutAmount(p.amountFcfa, p.currency)} vers {topup ? "votre portefeuille SafeLinkHub" : payoutMethodLabel(p.provider, p.countryCode, p.operator)}
            </h3>
            <p className="text-sm text-ink-soft">
              {!topup && <span className="whitespace-nowrap">{formatPayoutPhone(p.phone, payoutDial(p.provider, p.countryCode, p.operator))} · </span>}
              via {PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider}
              {p.feeFcfa !== null && `, ${formatPayoutAmount(p.feeFcfa, p.currency)} de frais`}
              {p.commissionFcfa > 0 && `, ${formatPayoutAmount(p.commissionFcfa, p.currency)} de commission`}
            </p>
          </div>
        </div>

        <ol className="mt-6">
          {steps.map((s, i) => (
            <li key={s.name} aria-current={s.state === "now" || s.state === "warn" ? "step" : undefined} className="flex gap-3.5">
              <span aria-hidden="true" className="flex flex-col items-center">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border ${DOT[s.state]}`}>
                  {s.state === "done" ? <Check className="h-4 w-4" strokeWidth={2.5} /> : s.state === "warn" ? <TriangleAlert className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                </span>
                {i < steps.length - 1 && <span className={`w-0.5 flex-1 ${s.state === "done" ? "bg-slate-deep" : "bg-line"}`} />}
              </span>
              <div className={i < steps.length - 1 ? "pb-5" : ""}>
                <p className={`pt-1 text-sm font-semibold ${s.state === "todo" ? "text-ink-soft" : "text-ink"}`}>
                  <span className="sr-only">{SAY[s.state]} : </span>
                  {s.name}
                </p>
                <p className={`text-xs ${s.state === "warn" ? "text-warn" : "text-ink-soft"}`}>{s.note}</p>
              </div>
            </li>
          ))}
        </ol>

        {(p.status === "scheduled" || p.status === "awaiting_approval") && (
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
            <CancelPayoutButton id={p.id} />
            <p className="min-w-0 flex-[1_1_14rem] text-xs text-ink-soft">Possible tant que l&apos;argent n&apos;est pas parti. Rien n&apos;est débité avant.</p>
          </div>
        )}
      </article>
    </TrackerFocus>
  );
}
