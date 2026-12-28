"use client";

import { Banknote, Check, Wifi } from "lucide-react";
import ChoiceCards from "@/components/ui/ChoiceCards";
import { AUTO_SETUP_OFFERS, autoSetupPriceFcfa, formatFcfa, type AutoSetupOffer, type AutoSetupPrices } from "@/lib/billing/auto-setup-gate-config";
import { useTr } from "@/lib/i18n/phrases/client";

/** Les deux offres de l'auto-setup, avec leur contenu et leur prix. */
export default function OfferCards({ value, onChange, prices, paid }: {
  value: AutoSetupOffer | null;
  onChange: (offer: AutoSetupOffer) => void;
  prices: AutoSetupPrices | null;
  /** Offre déjà réglée : l'autre n'est plus proposée. */
  paid: AutoSetupOffer | null;
}) {
  const tr = useTr();
  return (
    <ChoiceCards
      name="offre"
      aria-label={tr("Votre offre")}
      className="md:grid-cols-2"
      value={value}
      onChange={onChange}
      options={AUTO_SETUP_OFFERS.map((o) => ({
        value: o.id,
        icon: o.id === "simple" ? Wifi : Banknote,
        title: tr(o.label),
        text: (
          <>
            {tr(o.text)}
            {o.features.map((f) => (
              <span key={f} className="mt-1.5 flex items-start gap-2 text-ink first-of-type:mt-3">
                <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
                {tr(f)}
              </span>
            ))}
          </>
        ),
        meta: paid === o.id ? tr("Déjà réglée") : prices && !paid ? <span className="text-xl font-bold">{formatFcfa(autoSetupPriceFcfa(prices, o.id))}</span> : null,
        disabled: paid !== null && paid !== o.id,
      }))}
    />
  );
}
