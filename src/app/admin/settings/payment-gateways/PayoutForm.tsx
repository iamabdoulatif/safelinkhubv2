"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { requestPayout, type PayoutState } from "@/lib/payment-gateways/payout-actions";
import { PAYOUT_CATALOG, PAYOUT_PROVIDER_LABELS, type PayoutProviderId } from "@/lib/payment-gateways/payout-catalog";
import { Field, Input, Select } from "@/components/ui/Field";

/** Formulaire de retrait : fournisseur → pays → moyen (mobile money ou carte Djamo). */
export default function PayoutForm({ providers }: { providers: PayoutProviderId[] }) {
  const [state, action, pending] = useActionState<PayoutState, FormData>(requestPayout, undefined);
  const [provider, setProvider] = useState<PayoutProviderId>(providers[0]);
  const countries = PAYOUT_CATALOG[provider];
  const [iso2, setIso2] = useState(countries[0].iso2);
  const country = countries.find((c) => c.iso2 === iso2) ?? countries[0];
  const unit = country.currency === "XOF" || country.currency === "XAF" ? "FCFA" : country.currency;

  return (
    <form action={action} className="border border-line bg-paper p-4 rounded-xl">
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
            {providers.map((p) => (
              <option key={p} value={p}>{PAYOUT_PROVIDER_LABELS[p]}</option>
            ))}
          </Select>
        </Field>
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
        <Field id="payout-amount" label={`Montant (${unit})`} required>
          <Input name="amount" type="number" inputMode="numeric" min={100} step={1} required />
        </Field>
        <Field id="payout-phone" label="Numéro du compte" hint={`Numéro mobile money (ou Djamo), indicatif +${country.dial}`} required>
          <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
        </Field>
        <Field id="payout-name" label="Nom du titulaire (facultatif)">
          <Input name="name" autoComplete="name" maxLength={80} />
        </Field>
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
        {pending ? "Vérification…" : "Demander le retrait"}
      </button>
      <p className="mt-2 text-xs text-ink-soft">
        Chaque retrait passe un contrôle antifraude puis une courte période de réserve pendant laquelle
        vous pouvez l&apos;annuler. Hors zone FCFA, il est validé par notre équipe. Vous êtes prévenu
        par e-mail à chaque étape.
      </p>
    </form>
  );
}
