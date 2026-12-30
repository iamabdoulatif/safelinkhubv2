"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Check, Plus, TriangleAlert } from "lucide-react";
import { requestPayout, type PayoutPanel, type PayoutState } from "@/lib/payment-gateways/payout-actions";
import {
  FCFA_CURRENCIES,
  findPayoutDestination,
  formatPayoutAmount,
  PAYOUT_CATALOG,
  PAYOUT_PROVIDER_LABELS,
  type PayoutProviderId,
} from "@/lib/payment-gateways/payout-catalog";
import { availableFor, commissionPossible, feeKey, formatPayoutPhone, maxPayout, payoutCommission, payoutFee } from "@/lib/payment-gateways/payout-view";
import { Field, Input, Select } from "@/components/ui/Field";
import OperatorLogo from "./OperatorLogo";
import { announceTracker } from "./TrackerFocus";

const MIN = 100;
const PRESETS = [10_000, 25_000, 50_000];
const nf = new Intl.NumberFormat("fr-FR");
const day = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Africa/Abidjan" }).replace(" ", "\u00a0");

/** Le solde FCFA le mieux rempli d'abord : ouvrir sur un solde vide fait croire qu'il n'y a rien à retirer. */
const fullest = (providers: Props["providers"]) => {
  const fcfa = (p: Props["providers"][number]) => p.balances.reduce((n, b) => (FCFA_CURRENCIES.has(b.currency) ? n + b.amount : n), 0);
  return providers.reduce((best, p) => (fcfa(p) > fcfa(best) ? p : best)).provider;
};

type Props = Pick<Extract<PayoutPanel, { configured: true }>, "providers" | "topupProviders" | "topupTo" | "commissionBps" | "fees" | "accounts">;

/** Option à choix unique : radio natif (flèches, lecteur d'écran) habillé en ligne ou en pilule. */
function Option({ name, on, onPick, required, pill, children }: { name: string; on: boolean; onPick: () => void; required?: boolean; pill?: boolean; children: ReactNode }) {
  return (
    <label
      className={`flex cursor-pointer items-center border transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-deep ${
        pill ? "min-h-11 gap-2 rounded-full px-4 text-sm font-medium" : "min-h-14 gap-3 rounded-xl px-3.5 py-2.5"
      } ${on ? "border-slate-deep bg-brand text-slate-deep" : "border-line-strong bg-paper text-ink hover:border-ink"}`}
    >
      <input type="radio" name={name} className="sr-only" checked={on} onChange={onPick} required={required} />
      {children}
    </label>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-2.5 text-sm text-ink ${strong ? "border-t border-line font-semibold" : ""}`}>
      <dt>{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Demande de retrait : montant, solde source, compte de réception, puis un
 * récapitulatif qui annonce les frais avant le code. La recharge du
 * portefeuille SafeLinkHub est une destination comme une autre ; son numéro est
 * fixé par le serveur.
 */
export default function PayoutForm({ providers, topupProviders, topupTo, commissionBps, fees, accounts }: Props) {
  const [state, action, pending] = useActionState<PayoutState, FormData>(requestPayout, undefined);
  const [amount, setAmount] = useState(0);
  const [provider, setProvider] = useState<PayoutProviderId>(() => fullest(providers));
  const usable = accounts.filter((a) => findPayoutDestination(provider, a.countryCode, a.operator));
  const topup = topupTo && topupProviders.includes(provider) ? topupTo : null;

  // « new », « wallet » ou l'indice du compte dans `accounts`.
  const [picked, setPicked] = useState<number | "new" | "wallet">(0);
  const account = typeof picked === "number" ? usable.find((a) => a === accounts[picked]) ?? usable[0] : undefined;
  const target = picked === "wallet" && topup ? "wallet" : account ? "account" : "new";

  const countries = PAYOUT_CATALOG[provider];
  const [iso2, setIso2] = useState(countries[0].iso2);
  const country = countries.find((c) => c.iso2 === iso2) ?? countries[0];
  const [methodId, setMethodId] = useState("");
  const method = country.methods.find((m) => m.id === methodId);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");

  const dest =
    target === "wallet"
      ? findPayoutDestination(provider, topup!.iso2, topup!.methodId)
      : target === "account"
        ? findPayoutDestination(provider, account!.countryCode, account!.operator)
        : { country, method };
  const { currency, iso2: destIso2, dial } = dest?.country ?? country;
  const label = dest?.method?.label;
  const via = PAYOUT_PROVIDER_LABELS[provider];
  const source = providers.find((p) => p.provider === provider)!;
  const available = availableFor(source.balances, currency, destIso2, label);
  const rates = label ? fees[feeKey(provider, destIso2, label)] : undefined;
  const fee = payoutFee(amount, rates);
  const bps = target !== "wallet" && commissionPossible(provider, destIso2, dest?.method?.id ?? "", topupTo) ? commissionBps : 0;
  const commission = payoutCommission(amount, bps);
  const total = amount + (fee ?? 0) + commission;
  const max = available === null ? null : maxPayout(available, rates, bps);
  const money = (n: number) => formatPayoutAmount(n, currency);

  const problem =
    amount > 0 && amount < MIN
      ? `Le minimum est de ${money(MIN)}.`
      : max !== null && amount > 0 && amount > max
        ? max < MIN
          ? `Solde ${via} insuffisant : ${money(Math.floor(available!))} disponibles.`
          : `${rates || bps ? "Avec les frais, vous" : "Vous"} pouvez recevoir au plus ${money(max)} depuis ${via}.`
        : null;

  const to = target === "wallet" ? "Portefeuille SafeLinkHub" : `${label ?? "opérateur à choisir"}${account ? ` · ${formatPayoutPhone(account.phone, dial)}` : phone ? ` · ${phone}` : ""}`;
  const presets = [
    ...(FCFA_CURRENCIES.has(currency) ? PRESETS.filter((n) => max === null || n < max).map((n) => ({ n, label: nf.format(n) })) : []),
    ...(max !== null && max >= MIN ? [{ n: max, label: "Tout retirer" }] : []),
  ];

  // Pas `action=` : React viderait le formulaire après un refus du serveur.
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    announceTracker();
    startTransition(() => action(data));
    // Un code ne sert qu'une fois : en cas de refus, il en faut un nouveau.
    (form.elements.namedItem("code") as HTMLInputElement).value = "";
  }

  return (
    <form onSubmit={submit} className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <input type="hidden" name="provider" value={provider} />
      <input type="hidden" name="amount" value={amount} />
      <input type="hidden" name="commission" value={commission} />
      {target === "wallet" ? (
        <input type="hidden" name="purpose" value="wallet_topup" />
      ) : (
        <>
          <input type="hidden" name="country" value={destIso2} />
          <input type="hidden" name="method" value={dest?.method?.id ?? ""} />
          <input type="hidden" name="phone" value={account?.phone ?? phone} />
          <input type="hidden" name="name" value={account ? (account.name ?? "") : name} />
        </>
      )}

      <div className="flex min-w-0 flex-col gap-5 rounded-2xl border border-line bg-paper p-4 sm:p-6">
        <div>
          <label htmlFor="payout-amount" className="text-lg font-semibold text-ink">Combien voulez-vous recevoir ?</label>
          <div className="mt-2 flex items-baseline gap-2.5 border-b-2 border-line-strong pb-1 focus-within:border-slate-deep">
            <input
              id="payout-amount"
              inputMode="numeric"
              autoComplete="off"
              required
              placeholder="0"
              value={amount ? nf.format(amount) : ""}
              onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, "").slice(0, 9)))}
              aria-describedby="payout-problem"
              aria-invalid={problem ? true : undefined}
              className="min-w-[1ch] max-w-[80%] field-sizing-content border-0 bg-transparent p-0 text-[44px] leading-[52px] font-semibold tracking-tight text-ink tabular-nums outline-none! placeholder:text-ink-soft sm:text-[52px] sm:leading-[60px]"
            />
            <span className="text-xl font-semibold text-ink">{currency}</span>
          </div>
          <p id="payout-problem" aria-live="polite" className={problem ? "mt-2 text-sm font-medium text-err" : "sr-only"}>{problem}</p>
          {presets.length > 0 && (
            <div role="group" aria-label="Montants rapides" className="mt-3 flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={amount === p.n}
                  onClick={() => setAmount(p.n)}
                  className="min-h-11 cursor-pointer rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink transition-colors hover:border-ink aria-pressed:border-slate-deep aria-pressed:bg-brand aria-pressed:text-slate-deep"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-ink">Depuis</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {providers.map((p) => (
              <Option key={p.provider} pill name="payout-source" on={p.provider === provider} onPick={() => setProvider(p.provider)}>
                {PAYOUT_PROVIDER_LABELS[p.provider]}
                {p.balances.length === 1 && <span className="tabular-nums">· {formatPayoutAmount(Math.floor(p.balances[0].amount), p.balances[0].currency)}</span>}
              </Option>
            ))}
          </div>
          <SourceNote source={source} />
        </fieldset>

        <fieldset className="min-w-0 border-t border-line pt-5">
          <legend className="sr-only">Compte de réception</legend>
          <h3 aria-hidden="true" className="text-lg font-semibold text-ink">Sur quel compte ?</h3>
          <div className="mt-3 flex flex-col gap-2">
            {usable.map((a) => (
              <Option key={`${a.countryCode}${a.operator}${a.phone}`} name="payout-account" on={target === "account" && a === account} onPick={() => setPicked(accounts.indexOf(a))}>
                <OperatorLogo method={a.operator} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold">
                    {findPayoutDestination(provider, a.countryCode, a.operator)!.method.label} · <span className="whitespace-nowrap">{formatPayoutPhone(a.phone, findPayoutDestination(provider, a.countryCode, a.operator)!.country.dial)}</span>
                  </span>
                  <span className={`block text-[13px] ${target === "account" && a === account ? "" : "text-ink-soft"}`}>
                    Dernier retrait : {formatPayoutAmount(a.lastAmount, a.currency)}, le {day(a.lastAt)}
                  </span>
                </span>
                {target === "account" && a === account && <Check aria-hidden="true" className="h-5 w-5 shrink-0" />}
              </Option>
            ))}
            {topup && (
              <Option name="payout-account" on={target === "wallet"} onPick={() => setPicked("wallet")}>
                <OperatorLogo method="wallet" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold">Mon portefeuille SafeLinkHub</span>
                  <span className={`block text-[13px] ${target === "wallet" ? "" : "text-ink-soft"}`}>Crédité dans Compte → Facturation dès que {via} confirme</span>
                </span>
                {target === "wallet" && <Check aria-hidden="true" className="h-5 w-5 shrink-0" />}
              </Option>
            )}
            {(usable.length > 0 || topup) && (
              <Option name="payout-account" on={target === "new"} onPick={() => setPicked("new")}>
                <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-clay text-slate-deep">
                  <Plus className="h-5 w-5" />
                </span>
                <span className="text-sm font-semibold">Un autre numéro</span>
              </Option>
            )}
          </div>

          {target === "new" && (
            <div className="mt-4 flex flex-col gap-4">
              {countries.length > 1 && (
                <Field id="payout-country" label="Pays">
                  <Select value={country.iso2} onChange={(e) => setIso2(e.target.value)}>
                    {countries.map((c) => (
                      <option key={c.iso2} value={c.iso2}>{c.name} ({c.currency})</option>
                    ))}
                  </Select>
                </Field>
              )}
              <fieldset>
                <legend className="text-[13px] font-medium text-ink">Opérateur</legend>
                <div className="mt-1.5 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                  {country.methods.map((m) => (
                    <Option key={m.id} name="payout-method" required on={m.id === methodId} onPick={() => setMethodId(m.id)}>
                      <OperatorLogo method={m.id} size={32} />
                      <span className="text-sm font-medium">{m.label}</span>
                    </Option>
                  ))}
                </div>
              </fieldset>
              <Field id="payout-phone" label="Numéro du compte" hint={`Indicatif +${country.dial}. Premier retrait vers ce numéro : la réserve de sécurité dure 24 h.`} required>
                <Input type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
              <Field id="payout-name" label="Nom du titulaire (facultatif)">
                <Input autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
          )}
        </fieldset>
      </div>

      <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-paper p-4 sm:p-6 lg:sticky lg:top-20">
        <div>
          <h3 className="text-lg font-semibold text-ink">Récapitulatif</h3>
          <p className="mt-1 text-sm text-ink">Vers <strong className="font-semibold">{to}</strong></p>
        </div>
        <dl>
          <Line label={target === "wallet" ? "Vous ajoutez" : "Vous recevez"} value={amount ? money(amount) : "—"} />
          <Line label={`Frais ${via}`} value={!amount || !label ? "—" : fee === null ? "Non communiqués" : money(fee)} />
          {commission > 0 && <Line label={`Commission SafeLinkHub (${(bps / 100).toLocaleString("fr-FR")} %)`} value={money(commission)} />}
          {fee !== null && amount > 0 && <Line strong label="Débité de votre solde" value={money(total)} />}
          {fee !== null && amount > 0 && available !== null && total <= available && <Line label="Il restera" value={money(Math.floor(available - total))} />}
        </dl>
        {amount > 0 && fee === null && label && (
          <p className="text-xs text-ink-soft">Les frais de {via} pour ce retrait ne sont pas connus d&apos;avance : prévoyez une marge. Ils s&apos;afficheront dans l&apos;historique s&apos;il les communique.</p>
        )}
        <Field id="payout-code" label="Code à 6 chiffres" hint="Dans votre application d'authentification." required>
          <Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className="h-12! text-xl! font-semibold tracking-[0.3em]" />
        </Field>

        {state?.ok === true && (
          <p role="status" className="flex items-start gap-1.5 rounded-lg bg-clay px-3 py-2 text-sm text-ok">
            <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /> {state.message}
          </p>
        )}
        {state?.ok === false && <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">{state.error}</p>}

        <button type="submit" disabled={pending || !amount || Boolean(problem)} aria-busy={pending} className="btn btn-lg btn-primary w-full">
          {pending ? "Vérification…" : `${target === "wallet" ? "Recharger" : "Retirer"}${amount ? ` ${money(amount)}` : ""}`}
        </button>
        <p className="text-xs text-ink-soft">
          Notre équipe vérifie la demande, puis l&apos;argent part après une réserve de 1 h à 24 h. Vous pouvez annuler jusque-là.
        </p>
      </div>
    </form>
  );
}

/** Ce que le seul chiffre du bouton ne dit pas : erreur de lecture, soldes multiples, argent en attente. */
function SourceNote({ source }: { source: Props["providers"][number] }) {
  const via = PAYOUT_PROVIDER_LABELS[source.provider];
  const show = (n: number, c: string) => formatPayoutAmount(Math.floor(n), c);
  if (source.error) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-sm text-warn">
        <TriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0" /> Solde {via} non lu : {source.error}
      </p>
    );
  }
  const waiting = source.balances.filter((b) => b.pending);
  const lines = [
    source.balances.length > 1 ? `Soldes ${via} : ${source.balances.map((b) => `${b.label ? `${b.label} ` : ""}${show(b.amount, b.currency)}`).join(", ")}.` : "",
    source.provider === "feexpay" ? "Un retrait Wave ne puise que dans vos ventes Wave, et ainsi de suite." : "",
    waiting.length ? `${waiting.map((b) => show(b.pending!, b.currency)).join(", ")} en attente, pas encore retirables.` : "",
    source.provider === "genius_pay" ? "C'est votre wallet de retrait Genius Pay, pas le solde « Disponible »." : "",
  ].filter(Boolean);
  return lines.length ? <p className="mt-2 text-xs text-ink-soft">{lines.join(" ")}</p> : null;
}
