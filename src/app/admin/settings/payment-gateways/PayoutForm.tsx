"use client";

import { useActionState } from "react";
import { Check } from "lucide-react";
import { requestPayout, type PayoutState } from "@/lib/payment-gateways/payout-actions";
import { Field, Input, Select } from "@/components/ui/Field";

export default function PayoutForm({ operators }: { operators: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState<PayoutState, FormData>(requestPayout, undefined);

  return (
    <form action={action} className="border border-line bg-paper p-4 rounded-xl">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="payout-amount" label="Montant (FCFA)" required>
          <Input name="amount" type="number" inputMode="numeric" min={100} step={1} required />
        </Field>
        <Field id="payout-operator" label="Opérateur" required>
          <Select name="operator" required defaultValue="">
            <option value="" disabled>Choisir…</option>
            {operators.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field id="payout-phone" label="Numéro mobile money" hint="10 chiffres, ex. 07 00 00 00 00" required>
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
        vous pouvez l&apos;annuler. Vous êtes prévenu par e-mail à chaque étape.
      </p>
    </form>
  );
}
