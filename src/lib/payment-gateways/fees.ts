// Frais de Genius Pay et SasPay, à l'encaissement et au retrait, pour le
// tableau de bord. Module serveur.
//
// SasPay publie les deux tarifs du compte (GET /pricing/my-rates/). Genius Pay
// ne donne par API que ceux des retraits (GET /payouts/rails, clé payout) : ses
// frais d'encaissement viennent de sa page publique, datée à l'écran.

import { and, eq, inArray } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { PAYOUT_CATALOG } from "./payout-catalog";
import { getOrgPayoutCreds, geniusPayoutRails, saspayRates } from "./payout-providers";

/** `percent` : une valeur, ou une fourchette selon le prestataire. */
export type Fee = {
  percent: number[];
  fixed: number;
  min: number | null;
  max: number | null;
  /** Payés en plus par le client (encaissement). */
  byCustomer: boolean;
  /** Montants auxquels ce tarif s'applique ; null = sans limite connue. */
  from: number | null;
  upTo: number | null;
};
export type FeeRow = { method: string; payin: Fee[]; payout: Fee[] };
export type CountryFees = { iso2: string; name: string; currency: string; rows: FeeRow[] };
export type FeeProvider = "genius_pay" | "saspay";
export type ProviderFees = { provider: FeeProvider; countries: CountryFees[]; payoutUnknown: boolean };

const flat = (...percent: number[]): Fee[] => [{ percent, fixed: 100, min: null, max: null, byCustomer: false, from: null, upTo: null }];

export const GENIUS_PRICING = { url: "https://geniuspay.ci/pricing", readOn: "2026-12-30" };
/**
 * Encaissement Genius Pay au portail, frais de l'opérateur compris (+ 1 % + 100 F).
 * ponytail: relevé à la main, l'API ne le donne pas. MTN et Moov passent par
 * PAL/PawaPay (4,5 %) ou PaiementPro (6 %) ; Orange direct et Djamo n'y sont pas publiés.
 */
const GENIUS_PAYIN: Record<string, Fee[]> = {
  wave: flat(2.5),
  mtn_money: flat(4.5, 6),
  moov_money: flat(4.5, 6),
};

type Json = Record<string, unknown>;
const n = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

/** Paliers SasPay d'un sens (payin | payout), vide si indisponible. */
function saspayFees(side: unknown, payin: boolean): Fee[] {
  const s = (side ?? {}) as Json;
  if (s.available === false) return [];
  return list(s.tiers).flatMap((t) => {
    const percent = n(t.percent);
    if (percent === null) return [];
    return { percent: [percent], fixed: n(t.fixed) ?? 0, min: n(t.floor_amount), max: n(t.cap_amount), byCustomer: payin && t.fee_charge_mode === "ADD_ON", from: n(t.min_amount), upTo: n(t.max_amount) };
  }).sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
}

const known = (c: CountryFees) => ({ ...c, rows: c.rows.filter((r) => r.payin.length || r.payout.length) });

export function parseSaspayFees(rates: Json[]): CountryFees[] {
  return PAYOUT_CATALOG.saspay
    .map((c) =>
      known({
        iso2: c.iso2, name: c.name, currency: c.currency,
        rows: c.methods.map((m) => {
          const r = rates.find((x) => x.country_code === c.iso2 && x.network_code === m.code);
          return { method: m.label, payin: saspayFees(r?.payin, true), payout: saspayFees(r?.payout, false) };
        }),
      }),
    )
    .filter((c) => c.rows.length > 0);
}

export function parseGeniusFees(rails: Json[]): CountryFees[] {
  // Plusieurs prestataires possibles par opérateur : celui de plus haute priorité sert d'abord.
  const open = rails.filter((r) => r.enabled !== false).sort((a, b) => (n(a.priority) ?? 99) - (n(b.priority) ?? 99));
  return PAYOUT_CATALOG.genius_pay
    .map((c) =>
      known({
        iso2: c.iso2, name: c.name, currency: c.currency,
        rows: c.methods.map((m) => {
          const r = open.find((x) => x.country === c.iso2 && Array.isArray(x.operators) && x.operators.includes(m.code));
          const rate = n(r?.fee_rate);
          return {
            method: m.label,
            payin: c.iso2 === "CI" ? (GENIUS_PAYIN[m.id] ?? []) : [],
            // 0.025 → 2.5, sans traîne de virgule flottante.
            payout: rate === null ? [] : [{ percent: [Math.round(rate * 1e5) / 1e3], fixed: n(r?.fee_fixed) ?? 0, min: null, max: null, byCustomer: false, from: null, upTo: null }],
          };
        }),
      }),
    )
    .filter((c) => c.rows.length > 0);
}

/** Tarifs lus chez le fournisseur, gardés 1 h. Lève si illisibles : un échec n'est pas mis en cache. */
const readFees = unstable_cache(
  // `version` = dernière modification de la passerelle : une clé changée relit aussitôt.
  async (orgId: string, provider: FeeProvider, version: number): Promise<CountryFees[]> => {
    void version;
    const key = await getOrgPayoutCreds(orgId, provider);
    const rows = key ? await (provider === "saspay" ? saspayRates(key) : geniusPayoutRails(key)) : [];
    if (!rows.length) throw new Error("Tarifs illisibles.");
    return provider === "saspay" ? parseSaspayFees(rows) : parseGeniusFees(rows);
  },
  ["gateway-fees-2"],
  { revalidate: 3600 },
);

/** Frais des passerelles Genius Pay et SasPay activées par l'org. */
export async function getOrgFees(orgId: string): Promise<ProviderFees[]> {
  const rows = await getDb()
    .select({ provider: paymentGateways.provider, updatedAt: paymentGateways.updatedAt })
    .from(paymentGateways)
    .where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.enabled, true), inArray(paymentGateways.provider, ["genius_pay", "saspay"])));
  return Promise.all(
    rows.map(async (r) => {
      const provider = r.provider as FeeProvider;
      const countries = await readFees(orgId, provider, r.updatedAt.getTime()).catch(() => null);
      return { provider, countries: countries ?? (provider === "genius_pay" ? parseGeniusFees([]) : []), payoutUnknown: countries === null };
    }),
  );
}

const unitOf = (currency: string) => (currency === "XOF" || currency === "XAF" ? "F" : currency);

/** « jusqu'à 500 F », « de 501 à 1 000 000 F », « dès 501 F » ; vide sans limite. */
export function formatRange(fee: Fee, currency: string, locale: string, t: { upTo: string; between: string; above: string }): string {
  const unit = unitOf(currency);
  // Le franc CFA n'a pas de centimes : une tranche « 500,01 » commence à 501.
  const whole = unit === "F";
  const from = whole ? Math.ceil(fee.from ?? 0) : (fee.from ?? 0);
  const upTo = fee.upTo === null || !whole ? fee.upTo : Math.floor(fee.upTo);
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const text = upTo === null ? (from > 0 ? t.above : "") : from > 0 ? t.between : t.upTo;
  // Le montant garde son unité, mais la phrase peut passer à la ligne : la colonne reste étroite sur téléphone.
  return text.replace("{min}", nf.format(from)).replace("{max}", nf.format(upTo ?? 0)).replace(" {unit}", `\u00a0${unit}`);
}

/** « 1,8 % + 100 F (max 5 000 F) ». Une fourchette : « 4,5 à 6 % + 100 F ». */
export function formatFee(fee: Fee, currency: string, locale: string, to: string): string {
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const unit = unitOf(currency);
  const limits = [fee.min ? `min ${nf.format(fee.min)} ${unit}` : "", fee.max ? `max ${nf.format(fee.max)} ${unit}` : ""].filter(Boolean);
  // Espaces insécables dans chaque partie : la ligne ne se coupe qu'entre elles.
  return [
    `${fee.percent.map((p) => nf.format(p)).join(` ${to} `)} %`,
    fee.fixed ? `+ ${nf.format(fee.fixed)} ${unit}` : "",
    limits.length ? `(${limits.join(", ")})` : "",
  ].filter(Boolean).map((part) => part.replace(/ /g, "\u00a0")).join(" ");
}
