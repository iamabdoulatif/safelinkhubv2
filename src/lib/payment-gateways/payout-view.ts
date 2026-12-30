// Calculs de l'écran « Retirer mes gains » : frais, montant maximal, comptes
// déjà payés, étapes du suivi. Module PUR, importable côté client (testé).

import type { Fee } from "./fees";
import type { Balance } from "./payout-providers";
import { findPayoutDestination, payoutMethodLabel, PAYOUT_PROVIDER_LABELS, type PayoutProviderId } from "./payout-catalog";

/** Compte ayant déjà reçu un retrait. */
export type PayoutAccount = {
  countryCode: string;
  operator: string;
  phone: string;
  name: string | null;
  lastAmount: number;
  currency: string;
  lastAt: Date;
};

export type PayoutProgress = {
  provider: string;
  countryCode: string;
  operator: string;
  purpose: string;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
  releaseAt: Date | null;
};

export type PayoutStep = { name: string; note: string; state: "done" | "now" | "warn" | "todo" };

/** Retraits à suivre à l'écran. */
export const TRACKED_PAYOUTS = new Set(["awaiting_approval", "scheduled", "submitting", "pending", "processing", "unknown"]);
/** Demandes annulables, en vol ou au sort inconnu : une seule à la fois par organisation. */
export const BLOCKING_PAYOUTS = ["awaiting_approval", "scheduled", "submitting", "unknown"];

export const payoutWhen = (d: Date) =>
  d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });

/** « +2250700000012 » → « +225 07 00 00 00 12 » (espaces insécables). */
export function formatPayoutPhone(phone: string, dial: string | undefined): string {
  const d = phone.replace(/\D/g, "");
  if (!dial || !d.startsWith(dial)) return phone;
  return `+${dial}\u00a0${d.slice(dial.length).replace(/(\d\d)(?=\d)/g, "$1\u00a0")}`;
}

/** Clé de la grille des frais envoyée au navigateur. */
export const feeKey = (provider: string, iso2: string, methodLabel: string) => `${provider}:${iso2}:${methodLabel}`;

/** Frais débités EN PLUS du montant (Genius Pay, SasPay) ; null = tarif inconnu. */
export function payoutFee(amount: number, fees: Fee[] | undefined): number | null {
  const t = fees?.find((f) => amount >= (f.from ?? 0) && amount <= (f.upTo ?? Infinity));
  if (!t || t.percent.length !== 1) return null;
  const raw = (amount * t.percent[0]) / 100 + t.fixed;
  // Arrondi à 6 décimales d'abord : 25 000 × 1,1 % ne doit pas devenir 276.
  return Math.ceil(Number(Math.min(Math.max(raw, t.min ?? 0), t.max ?? Infinity).toFixed(6)));
}

export const MAX_COMMISSION_BPS = 2000;

/** « 1,5 » → 150 centièmes de pour cent ; null hors de 0 à 20 %, ou plus de deux décimales. */
export function parseCommissionPercent(raw: string): number | null {
  if (!/^\d{1,2}([.,]\d{1,2})?$/.test(raw.trim())) return null;
  const bps = Math.round(Number(raw.trim().replace(",", ".")) * 100);
  return bps <= MAX_COMMISSION_BPS ? bps : null;
}

export type CommissionPeriod = { bps: number; from: string; to: string };
export type CommissionSettings = { bps: number; period: CommissionPeriod | null };

/** Jour courant à Abidjan (UTC toute l'année), « AAAA-MM-JJ ». */
export const commissionToday = () => new Date().toISOString().slice(0, 10);

/** Taux en vigueur un jour donné : celui de la période, bornes incluses, sinon le taux permanent. */
export function commissionBpsOn({ bps, period }: CommissionSettings, day: string): number {
  return period && day >= period.from && day <= period.to ? period.bps : bps;
}

/** Ce qui cloche dans les dates d'une période, ou null. */
export function periodProblem(from: string, to: string, today: string): string | null {
  const real = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
  if (!real(from) || !real(to)) return "Indiquez la date de début et la date de fin.";
  if (to < from) return "La date de fin est avant la date de début.";
  if (to < today) return "Cette période est déjà passée.";
  return null;
}

/** Commission de la plateforme, au franc inférieur. Sous 100 F elle ne peut pas être versée : offerte. */
export function payoutCommission(amount: number, bps: number): number {
  const c = Math.floor((amount * bps) / 10_000);
  return c >= 100 ? c : 0;
}

/**
 * La commission part du MÊME solde que le retrait vers le numéro de réception
 * de la plateforme : même pays que ce numéro (un solde par pays), et même
 * opérateur chez FeexPay (un solde par opérateur). Ailleurs, retrait gratuit.
 */
export function commissionPossible(provider: string, iso2: string, methodId: string, to: { iso2: string; methodId: string } | null): boolean {
  if (!to || iso2 !== to.iso2 || !findPayoutDestination(provider, to.iso2, to.methodId)) return false;
  return provider !== "feexpay" || methodId === to.methodId;
}

/** Plus grand montant dont le total, frais et commission compris, tient dans le solde. */
export function maxPayout(available: number, fees: Fee[] | undefined, bps = 0): number {
  let lo = 0;
  let hi = Math.max(0, Math.floor(available));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (mid + (payoutFee(mid, fees) ?? 0) + payoutCommission(mid, bps) <= available) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Solde qui paiera ce retrait ; null = illisible. FeexPay sépare les siens par opérateur (« WAVE CI »). */
export function availableFor(balances: Balance[], currency: string, iso2: string, methodLabel: string | undefined): number | null {
  if (balances.some((b) => b.label)) {
    const label = `${methodLabel?.split(" ")[0].toUpperCase()} ${iso2}`;
    return balances.find((b) => b.label === label)?.amount ?? null;
  }
  return balances.find((b) => b.currency === currency)?.amount ?? null;
}

/** Destinations distinctes, la plus récente d'abord. `rows` : retraits versés, du plus récent au plus ancien. */
export function savedAccounts(
  rows: { countryCode: string; operator: string; phone: string; beneficiaryName: string | null; amountFcfa: number; currency: string; createdAt: Date }[],
  limit = 5,
): PayoutAccount[] {
  const seen = new Map<string, PayoutAccount>();
  for (const r of rows) {
    const key = `${r.countryCode}:${r.operator}:${r.phone}`;
    if (!seen.has(key)) {
      seen.set(key, { countryCode: r.countryCode, operator: r.operator, phone: r.phone, name: r.beneficiaryName, lastAmount: r.amountFcfa, currency: r.currency, lastAt: r.createdAt });
    }
  }
  return [...seen.values()].slice(0, limit);
}

/** Étapes d'un retrait en cours, de la demande à la réception. */
export function payoutSteps(p: PayoutProgress, now: Date): PayoutStep[] {
  const via = PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider;
  const topup = p.purpose === "wallet_topup";
  const at = ["awaiting_approval", "scheduled", "submitting", "pending"].indexOf(p.status === "processing" ? "pending" : p.status === "unknown" ? "submitting" : p.status) + 1;
  const state = (i: number): PayoutStep["state"] => (i < at ? "done" : i > at ? "todo" : p.status === "unknown" ? "warn" : "now");
  const due = p.releaseAt && p.releaseAt > now;
  return [
    { name: "Demande reçue", note: payoutWhen(p.createdAt) },
    at > 1
      ? { name: "Vérifiée par notre équipe", note: p.decidedAt ? payoutWhen(p.decidedAt) : "Terminé" }
      : { name: "Vérification par notre équipe", note: "En cours. Un e-mail vous préviendra." },
    {
      name: "Réserve de sécurité",
      note: at < 2 ? "De 1 h à 24 h après la vérification" : at > 2 ? "Terminée" : due ? `Départ à partir du ${payoutWhen(p.releaseAt!)}. Vous pouvez encore annuler.` : "Terminée, départ dans quelques minutes.",
    },
    {
      name: topup ? "Envoyé à SafeLinkHub" : `Envoyé à ${payoutMethodLabel(p.provider, p.countryCode, p.operator)}`,
      note: p.status === "unknown" ? `${via} n'a pas encore confirmé l'envoi. Nous vérifions auprès d'eux.` : at === 3 ? `Envoi en cours par ${via}` : `Par ${via}`,
    },
    { name: topup ? "Crédité sur votre portefeuille" : "Reçu sur votre compte", note: at === 4 ? `En attente de la confirmation de ${via}` : `Après confirmation de ${via}` },
  ].map((s, i) => ({ ...s, state: state(i) }));
}

/** Indicatif du pays d'un retrait enregistré. */
export const payoutDial = (provider: string, iso2: string, operator: string) => findPayoutDestination(provider, iso2, operator)?.country.dial;
