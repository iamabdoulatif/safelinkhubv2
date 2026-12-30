"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { setPayoutCommission } from "@/lib/payment-gateways/payout-actions";
import { parseCommissionPercent, payoutCommission } from "@/lib/payment-gateways/payout-view";

const pct = (bps: number) => (bps / 100).toLocaleString("fr-FR");
const EXAMPLE = 50_000;

/** Commission du super-admin sur les retraits des organisateurs. 0 % = gratuit. */
export default function CommissionForm({ bps, receivable }: { bps: number; receivable: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(pct(bps));
  const [result, setResult] = useState<Awaited<ReturnType<typeof setPayoutCommission>> | null>(null);
  const typed = parseCommissionPercent(value);

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (typed && typed > bps && !confirm(`Prélever ${pct(typed)} % sur les prochains retraits des organisateurs ?`)) return;
    start(async () => {
      const res = await setPayoutCommission(value).catch(() => ({ ok: false as const, error: "Enregistrement impossible. Vérifiez la connexion puis réessayez." }));
      setResult(res);
      if (res.ok) router.refresh();
    });
  }

  return (
    <form id="commission" onSubmit={save} className="scroll-mt-24 rounded-2xl border border-line bg-paper p-4 sm:p-6">
      <h2 className="text-lg font-semibold text-ink">Commission sur les retraits</h2>
      <p className="mt-1 max-w-[65ch] text-sm text-ink-soft">
        {bps ? `En ce moment : ${pct(bps)} %.` : "En ce moment : 0 %, les retraits sont gratuits pour tous."} Un nouveau
        taux s&apos;applique aux prochaines demandes ; celles déjà envoyées gardent le leur.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Field id="commission-taux" label="Taux, en %" className="w-36">
          <Input inputMode="decimal" autoComplete="off" required value={value} onChange={(e) => { setValue(e.target.value); setResult(null); }} />
        </Field>
        <Button type="submit" disabled={pending || typed === null || typed === bps}>{pending ? "Enregistrement…" : "Enregistrer le taux"}</Button>
      </div>
      <p role="status" className={`mt-3 text-sm ${result ? (result.ok ? "text-ok" : "text-err") : typed === null ? "text-err" : "text-ink"}`}>
        {result
          ? result.ok ? (result.bps ? `Taux enregistré : ${pct(result.bps)} %.` : "Taux enregistré : les retraits sont gratuits.") : result.error
          : typed === null
            ? "Indiquez un pourcentage entre 0 et 20."
            : typed === 0
              ? "À 0 %, l'organisateur ne paie que les frais de son fournisseur."
              : `Pour un retrait de ${EXAMPLE.toLocaleString("fr-FR")} XOF, vous prélevez ${payoutCommission(EXAMPLE, typed).toLocaleString("fr-FR")} XOF en plus.`}
      </p>
      <p className="mt-2 max-w-[65ch] text-xs text-ink-soft">
        Elle s&apos;ajoute au montant et part vers votre numéro de réception une fois le retrait versé. Sont
        gratuits : les recharges du portefeuille, vos propres retraits, une commission de moins de 100 XOF et
        les retraits hors du pays de votre numéro.
      </p>
      {!receivable && <p className="mt-2 text-sm text-warn">Aucun numéro de réception n&apos;est réglé sur le serveur : la commission ne sera pas prélevée.</p>}
    </form>
  );
}
