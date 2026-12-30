"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { clearCommissionPeriod, setPayoutCommission } from "@/lib/payment-gateways/payout-actions";
import { commissionBpsOn, parseCommissionPercent, payoutCommission, periodProblem, type CommissionSettings } from "@/lib/payment-gateways/payout-view";

const pct = (bps: number) => (bps / 100).toLocaleString("fr-FR");
const rate = (bps: number) => (bps ? `${pct(bps)} %` : "0 %, retraits gratuits");
const day = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const range = (from: string, to: string) => (from === to ? `le ${day(from)}` : `du ${day(from)} au ${day(to)} inclus`);
const EXAMPLE = 50_000;

/** Commission du super-admin sur les retraits des organisateurs, tout le temps ou sur une période. 0 % = gratuit. */
export default function CommissionForm({ settings, today, receivable }: { settings: CommissionSettings; today: string; receivable: boolean }) {
  const { bps, period } = settings;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [when, setWhen] = useState<"always" | "period">(period ? "period" : "always");
  const [value, setValue] = useState(pct(period ? period.bps : bps));
  const [from, setFrom] = useState(period?.from ?? today);
  const [to, setTo] = useState(period?.to ?? "");
  const [error, setError] = useState("");
  const typed = parseCommissionPercent(value);
  const dates = when === "period" ? periodProblem(from, to, today) : null;
  const same = when === "always" ? typed === bps : typed === period?.bps && from === period?.from && to === period?.to;

  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setError(""); };
  const pick = (next: "always" | "period") => {
    setWhen(next);
    setValue(pct(next === "period" && period ? period.bps : bps));
    setError("");
  };

  function run(action: () => ReturnType<typeof clearCommissionPeriod>) {
    start(async () => {
      const res = await action().catch(() => ({ ok: false as const, error: "Enregistrement impossible. Vérifiez la connexion puis réessayez." }));
      if (res.ok) router.refresh();
      else setError(res.error);
    });
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (typed && (when === "period" || typed > bps) && !confirm(`Prélever ${pct(typed)} % sur les retraits des organisateurs ${when === "period" ? range(from, to) : "à partir de maintenant"} ?`)) return;
    run(() => setPayoutCommission(value, when === "period" ? { from, to } : undefined));
  }

  const active = period !== null && today >= period.from;
  return (
    <form id="commission" onSubmit={save} className="scroll-mt-24 rounded-2xl border border-line bg-paper p-4 sm:p-6">
      <h2 className="text-lg font-semibold text-ink">Commission sur les retraits</h2>
      <div role="status" className="mt-1 max-w-[65ch] text-sm text-ink">
        <p>
          En ce moment : <strong className="font-semibold">{rate(commissionBpsOn(settings, today))}</strong>
          {active && `, ${period.from === period.to ? "aujourd'hui seulement" : `jusqu'au ${day(period.to)} inclus`}. Ensuite : ${rate(bps)}`}.
        </p>
        {period && !active && <p>Programmé : <strong className="font-semibold">{rate(period.bps)}</strong> {range(period.from, period.to)}.</p>}
      </div>
      {period && (
        <Button variant="secondary" className="mt-3" disabled={pending} onClick={() => run(clearCommissionPeriod)}>
          Supprimer la période
        </Button>
      )}

      <fieldset className="mt-5">
        <legend className="text-[13px] font-medium text-ink">Quand prélever ?</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {([["always", "Tout le temps"], ["period", "Sur une période"]] as const).map(([id, label]) => (
            <label key={id} className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-ink-soft px-4 text-sm font-medium text-ink has-checked:border-ink has-checked:bg-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
              <input type="radio" name="when" className="sr-only" checked={when === id} onChange={() => pick(id)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Field id="commission-taux" label="Taux, en %" className={when === "period" ? "w-full sm:w-28" : "w-28"}>
          <Input inputMode="decimal" autoComplete="off" required value={value} onChange={edit(setValue)} />
        </Field>
        {when === "period" && (
          <>
            <Field id="commission-du" label="Du" className="flex-1 basis-36 sm:max-w-44">
              <Input type="date" required value={from} onChange={edit(setFrom)} />
            </Field>
            <Field id="commission-au" label="Au (inclus)" className="flex-1 basis-36 sm:max-w-44">
              <Input type="date" required min={from > today ? from : today} value={to} onChange={edit(setTo)} />
            </Field>
          </>
        )}
        <Button type="submit" disabled={pending || typed === null || dates !== null || same}>{pending ? "Enregistrement…" : "Enregistrer le taux"}</Button>
      </div>
      <p role="status" className={`mt-3 text-sm ${error || typed === null || (dates && to) ? "text-err" : "text-ink"}`}>
        {error
          || (typed === null && "Indiquez un pourcentage entre 0 et 20.")
          || dates
          || (typed === 0
            ? "À 0 %, l'organisateur ne paie que les frais de son fournisseur."
            : `Pour un retrait de ${EXAMPLE.toLocaleString("fr-FR")} XOF, vous prélevez ${payoutCommission(EXAMPLE, typed ?? 0).toLocaleString("fr-FR")} XOF en plus.`)}
      </p>
      <p className="mt-2 max-w-[65ch] text-xs text-ink-soft">
        {when === "period"
          ? "Pendant la période, ce taux remplace celui de « Tout le temps ». Il s'applique aux retraits demandés ces jours-là, à l'heure d'Abidjan."
          : "Un nouveau taux s'applique aux prochaines demandes ; celles déjà envoyées gardent le leur."}{" "}
        La commission s&apos;ajoute au montant et part vers votre numéro de réception une fois le retrait versé. Sont
        gratuits : les recharges du portefeuille, vos propres retraits, une commission de moins de 100 XOF, les
        retraits hors du pays de votre numéro et, avec FeexPay, ceux vers un autre opérateur que le vôtre.
      </p>
      {!receivable && <p className="mt-2 text-sm text-warn">Aucun numéro de réception n&apos;est réglé sur le serveur : la commission ne sera pas prélevée.</p>}
    </form>
  );
}
