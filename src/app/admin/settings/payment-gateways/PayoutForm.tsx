"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { requestPayout, type PayoutState } from "@/lib/payment-gateways/payout-actions";
import { PAYOUT_CATALOG, PAYOUT_PROVIDER_LABELS, type PayoutProviderId } from "@/lib/payment-gateways/payout-catalog";
import { Field, Input, Select } from "@/components/ui/Field";

/**
 * Formulaire de retrait : fournisseur → pays → moyen (mobile money ou carte
 * Djamo), ou recharge du portefeuille SafeLinkHub (destination fixée par le
 * serveur, d'où l'absence de pays/numéro).
 */
export default function PayoutForm({ providers, topupProviders }: { providers: PayoutProviderId[]; topupProviders: PayoutProviderId[] }) {
  const [state, action, pending] = useActionState<PayoutState, FormData>(requestPayout, undefined);
  const [toWallet, setToWallet] = useState(false);
  const via = toWallet ? topupProviders : providers;
  const [chosen, setProvider] = useState<PayoutProviderId>(providers[0]);
  const provider = via.includes(chosen) ? chosen : via[0];
  const countries = PAYOUT_CATALOG[provider];
  const [iso2, setIso2] = useState(countries[0].iso2);
  const country = countries.find((c) => c.iso2 === iso2) ?? countries[0];
  const unit = country.currency === "XOF" || country.currency === "XAF" ? "XOF" : country.currency;

  return (
    <form action={action} className="border border-line bg-paper p-4 rounded-xl">
      {topupProviders.length > 0 && (
        <fieldset className="mb-3 flex flex-wrap gap-2">
          <legend className="sr-only">Destination</legend>
          {[
            { v: false, label: "Vers mon mobile money" },
            { v: true, label: "Recharger mon portefeuille SafeLinkHub" },
          ].map((o) => (
            <label key={o.label} className={`btn btn-sm cursor-pointer ${toWallet === o.v ? "btn-primary" : "btn-ghost"}`}>
              <input type="radio" name="destination" className="sr-only" checked={toWallet === o.v} onChange={() => setToWallet(o.v)} />
              {o.label}
            </label>
          ))}
        </fieldset>
      )}
      {toWallet && (
        <>
          <input type="hidden" name="purpose" value="wallet_topup" />
          <p className="mb-3 rounded-lg bg-clay px-3 py-2 text-xs text-ink">
            Le montant part de votre wallet de retrait vers SafeLinkHub et s&apos;ajoute à votre
            portefeuille XOF (Compte → Facturation) dès que le fournisseur confirme le versement.
          </p>
        </>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="payout-provider" label="Via" required>
          <Select
            name="provider"
            required
            value={provider}
            onChange={(e) => {
              const p = e.target.value as PayoutProviderId;
              setProvider(p);
              setIso2(PAYOUT_CATALOG[p][0].iso2);
            }}
          >
            {via.map((p) => (
              <option key={p} value={p}>{PAYOUT_PROVIDER_LABELS[p]}</option>
            ))}
          </Select>
        </Field>
        {!toWallet && (
          <>
        <Field id="payout-country" label="Pays" required>
          <Select name="country" required value={country.iso2} onChange={(e) => setIso2(e.target.value)}>
            {countries.map((c) => (
              <option key={c.iso2} value={c.iso2}>{c.name} ({c.currency})</option>
            ))}
          </Select>
        </Field>
        <Field id="payout-method" label="Recevoir sur" required>
          <Select key={`${provider}-${country.iso2}`} name="method" required defaultValue="">
            <option value="" disabled>Choisir…</option>
            {country.methods.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </Select>
        </Field>
          </>
        )}
        <Field id="payout-amount" label={`Montant (${unit})`} hint={provider === "saspay" ? "Les frais SasPay sont débités en plus." : undefined} required>
          <Input name="amount" type="number" inputMode="numeric" min={100} step={1} required />
        </Field>
        {!toWallet && (
          <>
        <Field id="payout-phone" label="Numéro du compte" hint={`Numéro mobile money (ou Djamo), indicatif +${country.dial}`} required>
          <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
        </Field>
        <Field id="payout-name" label="Nom du titulaire (facultatif)">
          <Input name="name" autoComplete="name" maxLength={80} />
        </Field>
          </>
        )}
        <Field id="payout-code" label="Code de double authentification" hint="Les 6 chiffres de votre application d'authentification." required className="sm:col-span-2">
          <Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
        </Field>
      </div>

      {state?.ok === true && (
        <p role="status" className="mt-3 flex items-center gap-1.5 rounded-lg bg-clay px-3 py-2 text-xs text-ok">
          <Check aria-hidden="true" className="h-3.5 w-3.5" /> {state.message}
        </p>
      )}
      {state?.ok === false && (
        <p role="alert" className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-xs text-err">{state.error}</p>
      )}

      <button type="submit" disabled={pending} className="btn btn-md btn-primary mt-4 w-full">
        {pending ? "Vérification…" : toWallet ? "Demander la recharge" : "Demander le retrait"}
      </button>
      <p className="mt-2 text-xs text-ink-soft">
        Chaque retrait passe un contrôle antifraude, est validé par notre équipe, puis attend une
        courte période de réserve pendant laquelle vous pouvez l&apos;annuler. Vous êtes prévenu par
        e-mail à chaque étape.
      </p>
    </form>
  );
}
