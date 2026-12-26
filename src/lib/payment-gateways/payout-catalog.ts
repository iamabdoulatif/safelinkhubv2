// Destinations de retrait par fournisseur : pays → devise → moyens (code propre
// au fournisseur). Module PUR, importable côté client (formulaire de retrait).
//
// Sources (lues le 06/12/2026) :
//  - GeniusPay : docs.geniuspay.ci/geniuspay-v3-guide-ia.md § 8 (types
//    mobile_money | bank_account | djamo) + « Rails disponibles » du dashboard
//    (55 corridors relevés le 06/12/2026, codes opérateur du formulaire Nouveau
//    payout). Virement bancaire (NG) et Interac (CA) non repris : ils exigent
//    un compte bancaire, pas un numéro.
//  - PawaPay : docs.pawapay.io/v2/docs/providers (codes ISO3, MMO seulement).
//  - SasPay  : docs.saspay.me (POST /payouts/initialize/, champ `method`).
//  - Paystack : OpenAPI PaystackOSS — virements en GHS/KES/NGN/ZAR uniquement
//    (pas de XOF) ; mobile money au Ghana et au Kenya. `code` = mot cherché dans
//    le nom de l'opérateur renvoyé par GET /bank?type=mobile_money (le
//    bank_code exact est lu à l'exécution, jamais deviné).
//  - FeexPay : docs.feexpay.me « Payout » v2 (lu le 21/12/2026). `code` = fin de
//    l'URL, puis « # » et le champ `network` quand une URL sert deux réseaux.
//    Orange et Wave Burkina non repris : ils exigent un code tapé par le
//    bénéficiaire au moment de l'envoi, or nos retraits partent en différé.
// Aucun ne verse vers une carte bancaire classique : la seule « carte » est Djamo
// (carte Visa ivoirienne rechargée par son numéro) chez GeniusPay et FeexPay.

export type PayoutProviderId = "genius_pay" | "pawapay" | "saspay" | "paystack" | "feexpay";

export type PayoutMethod = {
  id: string;
  label: string;
  /** Code envoyé au fournisseur. */
  code: string;
  kind: "mobile_money" | "card";
};

export type PayoutCountry = {
  iso2: string;
  name: string;
  dial: string;
  currency: string;
  methods: PayoutMethod[];
};

export const PAYOUT_PROVIDER_LABELS: Record<PayoutProviderId, string> = {
  genius_pay: "Genius Pay",
  pawapay: "PawaPay",
  saspay: "SasPay",
  paystack: "Paystack",
  feexpay: "FeexPay",
};

const m = (id: string, label: string, code: string, kind: PayoutMethod["kind"] = "mobile_money"): PayoutMethod => ({
  id,
  label,
  code,
  kind,
});

const ORANGE = "Orange Money";
const MTN = "MTN MoMo";
const MOOV = "Moov Money (Flooz)";
const WAVE = "Wave";
const AIRTEL = "Airtel Money";

export const PAYOUT_CATALOG: Record<PayoutProviderId, PayoutCountry[]> = {
  genius_pay: [
    {
      iso2: "CI", name: "Côte d'Ivoire", dial: "225", currency: "XOF",
      methods: [
        m("orange_money", ORANGE, "orange_money"),
        m("mtn_money", MTN, "mtn_money"),
        m("moov_money", MOOV, "moov_money"),
        m("wave", WAVE, "wave"),
        m("djamo", "Carte Djamo", "djamo", "card"),
      ],
    },
    { iso2: "SN", name: "Sénégal", dial: "221", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_money"), m("wave", WAVE, "wave"), m("free_money", "Free Money", "free_money"), m("mtn_money", MTN, "mtn_money"), m("djamo", "Carte Djamo", "djamo", "card")] },
    { iso2: "BJ", name: "Bénin", dial: "229", currency: "XOF", methods: [m("mtn_money", MTN, "mtn_money"), m("moov_money", MOOV, "moov_money")] },
    { iso2: "ML", name: "Mali", dial: "223", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_money"), m("moov_money", MOOV, "moov_money")] },
    { iso2: "BF", name: "Burkina Faso", dial: "226", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_money"), m("moov_money", MOOV, "moov_money")] },
    { iso2: "TG", name: "Togo", dial: "228", currency: "XOF", methods: [m("moov_money", MOOV, "moov_money"), m("tmoney", "T-Money", "tmoney")] },
    { iso2: "CM", name: "Cameroun", dial: "237", currency: "XAF", methods: [m("mtn_money", MTN, "mtn_money"), m("orange_money", ORANGE, "orange_money")] },
    { iso2: "GA", name: "Gabon", dial: "241", currency: "XAF", methods: [m("airtel_money", AIRTEL, "airtel_money")] },
    { iso2: "CG", name: "Congo", dial: "242", currency: "XAF", methods: [m("mtn_money", MTN, "mtn_money")] },
    { iso2: "GN", name: "Guinée", dial: "224", currency: "GNF", methods: [m("mtn_money", MTN, "mtn_money"), m("orange_money", ORANGE, "orange_money")] },
    { iso2: "CD", name: "RD Congo", dial: "243", currency: "CDF", methods: [m("orange_money", ORANGE, "orange_money"), m("airtel_money", AIRTEL, "airtel_money"), m("mpesa", "M-Pesa", "mpesa"), m("afrimoney", "Afrimoney", "afrimoney")] },
    { iso2: "GH", name: "Ghana", dial: "233", currency: "GHS", methods: [m("mtn_money", MTN, "mtn_money"), m("airtel_money", AIRTEL, "airtel_money"), m("telecel", "Telecel Cash", "telecel")] },
    { iso2: "GM", name: "Gambie", dial: "220", currency: "GMD", methods: [m("qmoney", "QMoney", "qmoney")] },
  ],
  pawapay: [
    { iso2: "CI", name: "Côte d'Ivoire", dial: "225", currency: "XOF", methods: [m("orange_money", ORANGE, "ORANGE_CIV"), m("mtn_money", MTN, "MTN_MOMO_CIV"), m("moov_money", MOOV, "MOOV_CIV"), m("wave", WAVE, "WAVE_CIV")] },
    { iso2: "SN", name: "Sénégal", dial: "221", currency: "XOF", methods: [m("orange_money", ORANGE, "ORANGE_SEN"), m("free_money", "Free Money", "FREE_SEN"), m("wave", WAVE, "WAVE_SEN")] },
    { iso2: "BF", name: "Burkina Faso", dial: "226", currency: "XOF", methods: [m("orange_money", ORANGE, "ORANGE_BFA"), m("moov_money", MOOV, "MOOV_BFA")] },
    { iso2: "BJ", name: "Bénin", dial: "229", currency: "XOF", methods: [m("mtn_money", MTN, "MTN_MOMO_BEN"), m("moov_money", MOOV, "MOOV_BEN")] },
    { iso2: "CM", name: "Cameroun", dial: "237", currency: "XAF", methods: [m("mtn_money", MTN, "MTN_MOMO_CMR"), m("orange_money", ORANGE, "ORANGE_CMR")] },
    { iso2: "GA", name: "Gabon", dial: "241", currency: "XAF", methods: [m("airtel_money", AIRTEL, "AIRTEL_GAB"), m("moov_money", MOOV, "MOOV_GAB")] },
    { iso2: "CG", name: "Congo", dial: "242", currency: "XAF", methods: [m("airtel_money", AIRTEL, "AIRTEL_COG"), m("mtn_money", MTN, "MTN_MOMO_COG")] },
    { iso2: "CD", name: "RD Congo", dial: "243", currency: "CDF", methods: [m("mpesa", "Vodacom M-Pesa", "VODACOM_MPESA_COD"), m("airtel_money", AIRTEL, "AIRTEL_COD"), m("orange_money", ORANGE, "ORANGE_COD")] },
  ],
  saspay: [
    { iso2: "CI", name: "Côte d'Ivoire", dial: "225", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_ci"), m("mtn_money", MTN, "mtn_ci"), m("moov_money", MOOV, "moov_ci"), m("wave", WAVE, "wave_ci")] },
    { iso2: "SN", name: "Sénégal", dial: "221", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_sn"), m("free_money", "Free Money", "freemoney_sn"), m("wave", WAVE, "wave_sn"), m("wizall", "Wizall", "wizall_sn")] },
    { iso2: "BF", name: "Burkina Faso", dial: "226", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_bf"), m("moov_money", MOOV, "moov_bf")] },
    { iso2: "BJ", name: "Bénin", dial: "229", currency: "XOF", methods: [m("mtn_money", MTN, "mtn_bj"), m("moov_money", MOOV, "moov_bj"), m("celtiis", "Celtiis Cash", "celtiis_bj")] },
    { iso2: "ML", name: "Mali", dial: "223", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_ml"), m("moov_money", MOOV, "moov_ml"), m("mobicash", "Mobicash", "mobi_cash_ml")] },
    { iso2: "TG", name: "Togo", dial: "228", currency: "XOF", methods: [m("moov_money", MOOV, "moov_tg"), m("togocel", "T-Money (Togocel)", "togocel")] },
    { iso2: "NE", name: "Niger", dial: "227", currency: "XOF", methods: [m("airtel_money", AIRTEL, "airtel_ne")] },
    { iso2: "CM", name: "Cameroun", dial: "237", currency: "XAF", methods: [m("mtn_money", MTN, "mtn_cm"), m("orange_money", ORANGE, "orange_cm")] },
    { iso2: "GN", name: "Guinée", dial: "224", currency: "GNF", methods: [m("mtn_money", MTN, "mtn_gn")] },
    { iso2: "CD", name: "RD Congo", dial: "243", currency: "CDF", methods: [m("airtel_money", AIRTEL, "airtel_cd"), m("orange_money", ORANGE, "orange_cd"), m("mpesa", "Vodacom M-Pesa", "vodacom_cd")] },
    { iso2: "GH", name: "Ghana", dial: "233", currency: "GHS", methods: [m("mtn_money", MTN, "mtn_gh"), m("airteltigo", "AirtelTigo Money", "tigo_gh"), m("telecel", "Telecel (Vodafone) Cash", "vodafone_gh")] },
    { iso2: "NG", name: "Nigeria", dial: "234", currency: "NGN", methods: [m("airtel_money", AIRTEL, "airtel_ng"), m("mtn_money", MTN, "mtn_ng")] },
    { iso2: "KE", name: "Kenya", dial: "254", currency: "KES", methods: [m("mpesa", "M-Pesa", "mpesa_ke")] },
    { iso2: "RW", name: "Rwanda", dial: "250", currency: "RWF", methods: [m("airtel_money", AIRTEL, "airtel_rw"), m("mtn_money", MTN, "mtn_rw")] },
    { iso2: "UG", name: "Ouganda", dial: "256", currency: "UGX", methods: [m("airtel_money", AIRTEL, "airtel_ug"), m("mtn_money", MTN, "mtn_ug")] },
    { iso2: "TZ", name: "Tanzanie", dial: "255", currency: "TZS", methods: [m("mpesa", "M-Pesa", "mpesa_tz"), m("airtel_money", AIRTEL, "airtel_tz"), m("tigo_pesa", "Tigo Pesa", "tigo_tz"), m("halopesa", "HaloPesa", "halopesa_tz")] },
    { iso2: "ZM", name: "Zambie", dial: "260", currency: "ZMW", methods: [m("mtn_money", MTN, "mtn_zm"), m("airtel_money", AIRTEL, "airtel_zm"), m("zamtel", "Zamtel Kwacha", "zamtel_zm")] },
    { iso2: "MW", name: "Malawi", dial: "265", currency: "MWK", methods: [m("airtel_money", AIRTEL, "airtel_mw"), m("tnm", "TNM Mpamba", "tnm_mw")] },
  ],
  paystack: [
    { iso2: "GH", name: "Ghana", dial: "233", currency: "GHS", methods: [m("mtn_money", MTN, "mtn"), m("telecel", "Telecel (Vodafone) Cash", "vodafone|telecel"), m("airteltigo", "AirtelTigo Money", "airteltigo|airtel tigo")] },
    { iso2: "KE", name: "Kenya", dial: "254", currency: "KES", methods: [m("mpesa", "M-Pesa", "m-pesa|mpesa")] },
  ],
  feexpay: [
    { iso2: "CI", name: "Côte d'Ivoire", dial: "225", currency: "XOF", methods: [m("wave", WAVE, "wave_ci"), m("orange_money", ORANGE, "orange_ci"), m("mtn_money", MTN, "mtn_ci"), m("moov_money", MOOV, "moov_ci"), m("djamo", "Carte Djamo", "djamo_ci", "card")] },
    { iso2: "BJ", name: "Bénin", dial: "229", currency: "XOF", methods: [m("mtn_money", MTN, "transfer/global#MTN"), m("moov_money", MOOV, "transfer/global#MOOV"), m("celtiis", "Celtiis Cash", "celtiis_bj#CELTIIS BJ")] },
    { iso2: "SN", name: "Sénégal", dial: "221", currency: "XOF", methods: [m("orange_money", ORANGE, "orange_sn"), m("wave", WAVE, "wave_sn"), m("free_money", "Free Money", "free_sn")] },
    { iso2: "TG", name: "Togo", dial: "228", currency: "XOF", methods: [m("moov_money", MOOV, "togo#MOOV TG"), m("togocel", "T-Money (Togocel)", "togo#TOGOCOM TG")] },
    { iso2: "BF", name: "Burkina Faso", dial: "226", currency: "XOF", methods: [m("moov_money", MOOV, "moov_bf")] },
    { iso2: "CG", name: "Congo", dial: "242", currency: "XAF", methods: [m("mtn_money", MTN, "mtn_cg")] },
  ],
};

/** Monnaies où les seuils antifraude/KYC (exprimés en XOF) s'appliquent tels quels. */
export const FCFA_CURRENCIES = new Set(["XOF", "XAF"]);

export function findPayoutDestination(
  provider: string,
  iso2: string,
  methodId: string,
): { country: PayoutCountry; method: PayoutMethod } | null {
  const country = PAYOUT_CATALOG[provider as PayoutProviderId]?.find((c) => c.iso2 === iso2);
  const method = country?.methods.find((x) => x.id === methodId);
  return country && method ? { country, method } : null;
}

/** Libellé lisible d'un moyen enregistré (tous fournisseurs confondus). */
export function payoutMethodLabel(provider: string, iso2: string, methodId: string): string {
  return findPayoutDestination(provider, iso2, methodId)?.method.label ?? methodId;
}

// Pays où le 0 initial FAIT PARTIE du numéro national (10 chiffres).
const KEEP_LEADING_ZERO = new Set(["CI", "BJ"]);

/**
 * Numéro saisi → E.164 « +<indicatif><national> », ou null. Accepte le format
 * local (avec ou sans 0), +indicatif ou 00indicatif. Pure (testée).
 */
export function normalizePayoutPhone(raw: string, country: Pick<PayoutCountry, "iso2" | "dial">): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (!d.startsWith(country.dial) || d.length < country.dial.length + 7) {
    if (!KEEP_LEADING_ZERO.has(country.iso2) && d.startsWith("0")) d = d.slice(1);
    d = `${country.dial}${d}`;
  }
  const national = d.slice(country.dial.length);
  if (KEEP_LEADING_ZERO.has(country.iso2) ? national.length !== 10 : national.length < 7 || national.length > 10) return null;
  return `+${d}`;
}

/** Format monétaire lisible : « 12 000 XOF », « 150 GHS ». */
export function formatPayoutAmount(amount: number, currency: string): string {
  return `${new Intl.NumberFormat("fr-FR").format(amount)} ${currency}`;
}

/**
 * Numéro de réception SafeLinkHub des recharges « portefeuille depuis mes
 * gains », lu dans WALLET_TOPUP_PAYOUT_TO : "PAYS:moyen:numéro", ex.
 * "CI:wave:+2250700000000". Pure (testée) ; null si absent ou mal formé.
 */
export function parseTopupTarget(raw: string | null | undefined): { iso2: string; methodId: string; phone: string } | null {
  const m = /^([A-Z]{2}):([a-z_]+):(\+?\d{8,15})$/.exec((raw ?? "").trim());
  return m ? { iso2: m[1], methodId: m[2], phone: m[3] } : null;
}

/** Fournisseurs capables de verser vers ce numéro, en XOF seulement (le portefeuille est en XOF). */
export function topupProvidersFor(
  target: { iso2: string; methodId: string } | null,
  providers: PayoutProviderId[],
): PayoutProviderId[] {
  if (!target) return [];
  return providers.filter((p) => {
    const d = findPayoutDestination(p, target.iso2, target.methodId);
    return d !== null && FCFA_CURRENCIES.has(d.country.currency);
  });
}
