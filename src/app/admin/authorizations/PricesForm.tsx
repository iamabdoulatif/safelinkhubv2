"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { updateAutoSetupPrices } from "@/lib/billing/auto-setup-authorization-actions";
import { MAX_PRICE_FCFA, MIN_PRICE_FCFA, type AutoSetupPrices } from "@/lib/billing/auto-setup-gate-config";

const FIELDS: { key: keyof AutoSetupPrices; label: string }[] = [
  { key: "mobileMoneyFcfa", label: "Hotspot avec Mobile Money" },
  { key: "simpleFcfa", label: "Hotspot simple" },
  { key: "dualWanFcfa", label: "Option partage de charge" },
];

/** Tarifs des offres d'auto-setup, réservés au super-admin. */
export default function PricesForm({ prices }: { prices: AutoSetupPrices }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ success: true } | { error: string } | null>(null);

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const price = (key: string) => Number(data.get(key));
    start(async () => {
      const res = await updateAutoSetupPrices({ mobileMoneyFcfa: price("mobileMoneyFcfa"), simpleFcfa: price("simpleFcfa"), dualWanFcfa: price("dualWanFcfa") })
        .catch(() => ({ error: "Enregistrement impossible. Vérifiez la connexion puis réessayez." }));
      setResult(res);
      if ("success" in res) router.refresh();
    });
  }

  return (
    <form onSubmit={save} onChange={() => setResult(null)} className="mt-6 rounded-xl border border-line-soft bg-paper p-4 sm:p-5">
      <h2 className="font-semibold text-ink">Prix des offres</h2>
      <p className="mt-1 text-sm text-ink-soft">En XOF, par routeur. Les demandes déjà envoyées et les paiements déjà faits gardent leur prix.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {FIELDS.map(({ key, label }) => (
          <Field key={key} id={`prix-${key}`} label={label}>
            <Input name={key} type="number" inputMode="numeric" required min={MIN_PRICE_FCFA} max={MAX_PRICE_FCFA} step={1} defaultValue={prices[key]} />
          </Field>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer les prix"}</Button>
        <p role="status" className={`text-sm ${result && "error" in result ? "text-err" : "text-ok"}`}>
          {result && ("error" in result ? result.error : "Prix enregistrés. Ils s'appliquent aux prochaines demandes.")}
        </p>
      </div>
    </form>
  );
}
