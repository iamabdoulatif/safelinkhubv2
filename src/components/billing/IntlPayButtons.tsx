"use client";

import { Bitcoin, CreditCard } from "lucide-react";
import { useTr } from "@/lib/i18n/phrases/client";
import {
  formatEurFromFcfa,
  INTL_PROVIDERS,
  type IntlProvider,
} from "@/lib/billing/international-providers";

/** Paiement hors mobile money. Rien ne s'affiche tant qu'aucune clé n'est posée. */
export default function IntlPayButtons({
  providers,
  amountFcfa,
  disabled,
  onPay,
}: {
  providers: IntlProvider[];
  amountFcfa: number | null;
  disabled: boolean;
  onPay: (provider: IntlProvider) => void;
}) {
  const tr = useTr();
  if (providers.length === 0) return null;
  return (
    <section aria-labelledby="intl-pay-title" className="mt-5 rounded-lg border border-line-soft p-3">
      <h3 id="intl-pay-title" className="text-sm font-semibold text-ink">
        {tr("Vous payez depuis l'étranger ?")}
      </h3>
      {amountFcfa !== null && (
        <p className="mt-0.5 text-xs text-ink-soft">
          {tr("Environ {0}. Aucune preuve à envoyer : tout se débloque dès le paiement confirmé.", [formatEurFromFcfa(amountFcfa)])}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {INTL_PROVIDERS.filter((p) => providers.includes(p.id)).map((p) => {
          const Icon = p.id === "stripe" ? CreditCard : Bitcoin;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => onPay(p.id)}
              className="flex min-h-11 items-center gap-2.5 rounded-lg border border-line-soft px-3 py-2 text-left hover:bg-clay disabled:opacity-60"
            >
              <Icon className="h-4.5 w-4.5 shrink-0 text-brand-deep" aria-hidden="true" />
              <span>
                <span className="block text-sm font-medium text-ink">{tr(p.label)}</span>
                <span className="block text-xs text-ink-soft">{tr(p.hint)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
