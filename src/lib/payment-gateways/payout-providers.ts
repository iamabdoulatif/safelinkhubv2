// Retraits multi-fournisseurs : une seule interface (envoyer, relire, soldes)
// au-dessus de GeniusPay, PawaPay, SasPay, Paystack et FeexPay. Module serveur.
//
// Statuts normalisés (ceux de GeniusPay) : pending | processing | succeeded |
// failed | cancelled | reversed. `ambiguous` = on ne sait pas si le fournisseur
// a pris la demande → le flux passe le retrait en « unknown », jamais relancé.
//
// Clé utilisée : la clé payout de la carte du fournisseur ; à défaut, pour
// PawaPay/SasPay/Paystack/FeexPay, la clé API de collecte (une même clé y sert aux
// deux, si la passerelle est activée). GeniusPay exige sa clé pk_payout_.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/mikrotik/crypto";
import { createPayout, findPayoutByReference, getPayout, getPayoutWalletBalance } from "./geniuspay-payout";
import { baseUrl as saspayBase } from "./saspay";
import { feexpayAmbiguous, feexpayBase, feexpayMessage, feexpayStatus } from "./feexpay";
import { formatPayoutAmount, PAYOUT_CATALOG, type PayoutCountry, type PayoutMethod, type PayoutProviderId } from "./payout-catalog";

export type ProviderPayout = { id: string; status: string; fee: number | null; failureReason: string | null };
export type SendResult = { ok: true; payout: ProviderPayout } | { ok: false; error: string; ambiguous: boolean };
export type ReadResult = { ok: true; payout: ProviderPayout } | { ok: false; error: string };
/** `label` : solde d'un seul opérateur (FeexPay les sépare). `pending` : pas encore retirable (SasPay). */
export type Balance = { currency: string; amount: number; label?: string; pending?: number };
export type BalancesResult = { ok: true; balances: Balance[] } | { ok: false; error: string };

export type PayoutTarget = {
  /** Id de la ligne org_payouts : référence ET clé d'idempotence chez le fournisseur. */
  reference: string;
  amount: number;
  country: PayoutCountry;
  method: PayoutMethod;
  /** E.164 « +<indicatif><national> ». */
  phone: string;
  name?: string;
};

// ── Clés ─────────────────────────────────────────────────────────────────────

type GatewayRow = typeof paymentGateways.$inferSelect;

function keyEnc(row: GatewayRow): string | null {
  // Passerelle sans retrait (SebPay) : absente du catalogue.
  if (!(row.provider in PAYOUT_CATALOG)) return null;
  if (row.provider === "feexpay" && !row.merchantId?.trim()) return null;
  if (row.provider === "genius_pay") return row.enabled ? row.payoutKeyEncrypted : null;
  return row.payoutKeyEncrypted ?? (row.enabled ? row.apiKeyEncrypted : null);
}

/** Fournisseurs avec lesquels l'org peut retirer (clé disponible). */
export async function listOrgPayoutProviders(orgId: string): Promise<PayoutProviderId[]> {
  const rows = await getDb().select().from(paymentGateways).where(eq(paymentGateways.orgId, orgId));
  return rows.filter((r) => keyEnc(r)).map((r) => r.provider as PayoutProviderId);
}

/** Clé du fournisseur ; pour FeexPay, « boutique:clé » (il exige les deux). */
export async function getOrgPayoutCreds(orgId: string, provider: string): Promise<string | null> {
  const [row] = await getDb()
    .select()
    .from(paymentGateways)
    .where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.provider, provider)))
    .limit(1);
  const enc = row ? keyEnc(row) : null;
  if (!enc) return null;
  try {
    const key = decryptSecret(enc).trim();
    if (!key) return null;
    return provider === "feexpay" ? `${row.merchantId!.trim()}:${key}` : key;
  } catch {
    return null;
  }
}

// ── HTTP commun ──────────────────────────────────────────────────────────────

type Http = { status: number; json: Record<string, unknown> | null; network: boolean };

async function http(
  url: string,
  init: { method: "GET" | "POST"; key: string; body?: unknown; headers?: Record<string, string> },
  fetchImpl: typeof fetch,
): Promise<Http> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${init.key}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { status: 0, json: null, network: true };
  }
  const text = await res.text().catch(() => "");
  let json: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    json = Array.isArray(parsed) ? { data: parsed } : (parsed as Record<string, unknown>);
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, network: res.status >= 500 || res.status === 0 || !json };
}

/**
 * POST rejouable sans risque (idempotent chez le fournisseur) : 3 essais sur
 * coupure/5xx. `network` reste vrai si UN essai a été coupé : un refus qui suit
 * (doublon, solde insuffisant) peut venir du premier envoi, déjà pris.
 */
async function retrying(run: () => Promise<Http>): Promise<Http> {
  let last = await run();
  let doubt = last.network;
  for (let i = 1; i < 3 && last.network; i++) {
    await new Promise((r) => setTimeout(r, 800 * i));
    last = await run();
    doubt ||= last.network;
  }
  return { ...last, network: doubt };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const digits = (phone: string) => phone.replace(/\D/g, "");

function apiMessage(json: Record<string, unknown> | null): string | null {
  if (!json) return null;
  const fr = obj(json.failureReason);
  const err = json.error;
  return (
    str(fr.failureMessage) ??
    str(json.message) ??
    (typeof err === "string" ? str(err) : str(obj(err).message)) ??
    null
  );
}

// ── PawaPay (docs.pawapay.io/v2) ─────────────────────────────────────────────

const pawapayBase = () => (process.env.PAWAPAY_BASE_URL || "https://api.pawapay.io").replace(/\/+$/, "");

/** Statut PawaPay → statut normalisé. Pure (testée). */
export function mapPawapayStatus(raw: string | null): string {
  if (raw === "COMPLETED") return "succeeded";
  if (raw === "FAILED") return "failed";
  return "processing"; // ACCEPTED, ENQUEUED, PROCESSING, IN_RECONCILIATION
}

async function pawapaySend(key: string, t: PayoutTarget, f: typeof fetch): Promise<SendResult> {
  const body = {
    payoutId: t.reference, // UUID de la ligne : un rejeu renvoie DUPLICATE_IGNORED
    recipient: { type: "MMO", accountDetails: { phoneNumber: digits(t.phone), provider: t.method.code } },
    amount: String(Math.round(t.amount)),
    currency: t.country.currency,
    clientReferenceId: t.reference,
    customerMessage: "SafeLinkHub",
  };
  const r = await retrying(() => http(`${pawapayBase()}/v2/payouts`, { method: "POST", key, body }, f));
  const status = str(r.json?.status);
  if (status === "ACCEPTED" || status === "DUPLICATE_IGNORED") {
    return { ok: true, payout: { id: t.reference, status: "processing", fee: null, failureReason: null } };
  }
  if (status === "REJECTED") {
    return { ok: false, error: apiMessage(r.json) ?? "Retrait refusé par PawaPay.", ambiguous: false };
  }
  // 500 sans statut : la doc impose de relire avant de conclure → ambigu.
  return { ok: false, error: apiMessage(r.json) ?? `PawaPay injoignable (${r.status}).`, ambiguous: true };
}

async function pawapayRead(key: string, id: string, f: typeof fetch): Promise<ReadResult> {
  const r = await http(`${pawapayBase()}/v2/payouts/${encodeURIComponent(id)}`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `PawaPay (${r.status}).` };
  if (r.json.status === "NOT_FOUND") {
    return { ok: true, payout: { id, status: "failed", fee: null, failureReason: "Retrait introuvable chez PawaPay." } };
  }
  const d = obj(r.json.data);
  return {
    ok: true,
    payout: { id, status: mapPawapayStatus(str(d.status)), fee: null, failureReason: str(obj(d.failureReason).failureMessage) },
  };
}

async function pawapayBalances(key: string, f: typeof fetch): Promise<BalancesResult> {
  const r = await http(`${pawapayBase()}/v2/wallet-balances`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `PawaPay (${r.status}).` };
  return { ok: true, balances: sumBalances((r.json.balances as unknown[]) ?? [], "balance") };
}

/** Additionne les soldes par devise (plusieurs wallets par pays chez PawaPay). Pure (testée). */
export function sumBalances(items: unknown[], field: string, divisor = 1): Balance[] {
  const by = new Map<string, number>();
  for (const it of items) {
    const o = obj(it);
    const cur = str(o.currency);
    const n = num(o[field]);
    if (cur && n !== null) by.set(cur, (by.get(cur) ?? 0) + n / divisor);
  }
  return [...by].map(([currency, amount]) => ({ currency, amount }));
}

// ── SasPay (docs.saspay.me — POST /payouts/initialize/) ─────────────────────

/** Statut SasPay → statut normalisé. Pure (testée). */
export function mapSaspayStatus(raw: string | null): string {
  switch ((raw ?? "").toUpperCase()) {
    case "SUCCESS":
      return "succeeded";
    case "FAILED":
      return "failed";
    case "CANCELLED":
      return "cancelled";
    default:
      return "processing";
  }
}

async function saspaySend(key: string, t: PayoutTarget, f: typeof fetch): Promise<SendResult> {
  const [first, ...rest] = (t.name ?? "").split(/\s+/).filter(Boolean);
  const body = {
    amount: String(Math.round(t.amount)),
    currency: t.country.currency,
    country: t.country.iso2,
    method: t.method.code,
    recipient: { msisdn: digits(t.phone) },
    customer: {
      first_name: first ?? "Organisateur",
      last_name: rest.join(" ") || "SafeLinkHub",
      phone: t.phone,
      email: "wifi@safelinkhub.io",
    },
    // La référence dans la description : seul champ visible à la fois dans le
    // tableau de bord SasPay et dans GET /transactions/ (metadata n'y est pas).
    description: `Retrait SafeLinkHub ${t.reference}`,
    metadata: { reference: t.reference },
    // Le bénéficiaire reçoit le montant exact, les frais sont débités en plus.
    // SasPay l'ignore en silence si le compte interdit ce choix : voir saspayPayout.
    fee_charge_mode: "ADD_ON",
  };
  const r = await retrying(() =>
    http(`${saspayBase(key)}/payouts/initialize/`, { method: "POST", key, body, headers: { "Idempotency-Key": t.reference } }, f),
  );
  const d = obj(r.json?.data ?? r.json);
  const id = str(d.id);
  if (r.status >= 200 && r.status < 300 && id) {
    return { ok: true, payout: { id, status: mapSaspayStatus(str(d.status)), fee: null, failureReason: null } };
  }
  const msg = apiMessage(r.json);
  if (r.status === 403 && /ip/i.test(msg ?? "")) {
    return { ok: false, error: "SasPay refuse l'IP du serveur : ajoutez-la à la liste blanche (app.saspay.me).", ambiguous: r.network };
  }
  return { ok: false, error: msg ?? `SasPay (${r.status}).`, ambiguous: r.network };
}

/** Transaction SasPay (retrait) → retrait normalisé. */
function saspayPayout(d: Record<string, unknown>, id: string): ProviderPayout {
  const status = mapSaspayStatus(str(d.status));
  const deducted = d.fee_charge_mode === "DEDUCTED" && status !== "failed" && status !== "cancelled";
  return {
    id,
    status,
    fee: num(d.client_fee),
    failureReason: deducted
      ? "Frais SasPay déduits du montant reçu. Pour les payer en plus, activez « Autoriser le choix du mode de frais par l'API » dans SasPay (Paramètres → Frais)."
      : null,
  };
}

/**
 * Retrait dont la réponse s'est perdue, retrouvé par sa référence.
 * ponytail: les 200 derniers retraits, suivre `next` si un compte en fait plus entre deux passages.
 */
async function saspayFind(key: string, reference: string, f: typeof fetch): Promise<ProviderPayout | null> {
  const r = await http(`${saspayBase(key)}/transactions/?flow_direction=OUTBOUND&page_size=200`, { method: "GET", key }, f);
  const hit = saspayResults(r).find((t) => (str(t.description) ?? "").includes(reference));
  const id = str(hit?.id);
  return hit && id ? saspayPayout(hit, id) : null;
}

function saspayResults(r: Http): Record<string, unknown>[] {
  if (!r.json || r.status >= 400) return [];
  const list = Array.isArray(r.json.data) ? r.json.data : (obj(r.json.data).results ?? r.json.results);
  return Array.isArray(list) ? list.map(obj) : [];
}

/** Tarifs du compte par pays et réseau ; vide si illisibles. */
export async function saspayRates(key: string, f: typeof fetch = fetch): Promise<Record<string, unknown>[]> {
  return saspayResults(await http(`${saspayBase(key)}/pricing/my-rates/`, { method: "GET", key }, f));
}

/** Routes de retrait Genius Pay et leurs frais (clé pk_payout_) ; vide si illisibles. */
export async function geniusPayoutRails(key: string, f: typeof fetch = fetch): Promise<Record<string, unknown>[]> {
  const r = await http("https://api.geniuspay.ci/v2/payouts/rails", { method: "GET", key }, f);
  return r.status === 200 && Array.isArray(r.json?.rails) ? r.json.rails.map(obj) : [];
}

/**
 * Message si le wallet SasPay du PAYS du bénéficiaire ne couvre pas le montant
 * et ses frais (un wallet par pays, même à devise égale). null = suffisant, ou
 * illisible : SasPay tranchera à l'envoi.
 */
export async function saspayShortfall(
  key: string,
  t: Pick<PayoutTarget, "amount" | "country" | "method">,
  f: typeof fetch = fetch,
): Promise<string | null> {
  const [balances, rates] = await Promise.all([
    http(`${saspayBase(key)}/merchant-balances/?page_size=100`, { method: "GET", key }, f).then(saspayResults),
    saspayRates(key, f),
  ]);
  // Pays non rendu en code ISO : on ne sait pas quel wallet lire.
  if (!balances.some((b) => /^[A-Z]{2}$/.test(str(b.country) ?? ""))) return null;
  const { iso2, name, currency } = t.country;
  const wallet = balances.find((b) => b.country === iso2 && b.currency === currency);
  if (wallet?.is_frozen === true) return `Votre wallet SasPay ${name} est gelé : contactez SasPay.`;
  const available = wallet ? num(wallet.available_amount) : 0;
  if (available === null) return null;

  const tiers = obj(rates.find((r) => r.country_code === iso2 && r.network_code === t.method.code)?.payout).tiers;
  const tier = (Array.isArray(tiers) ? tiers.map(obj) : []).find(
    (x) => t.amount >= (num(x.min_amount) ?? 0) && t.amount <= (num(x.max_amount) ?? Infinity),
  );
  const raw = tier ? (t.amount * (num(tier.percent) ?? 0)) / 100 + (num(tier.fixed) ?? 0) : 0;
  const fee = Math.ceil(Math.min(Math.max(raw, num(tier?.floor_amount) ?? 0), num(tier?.cap_amount) ?? Infinity));
  if (t.amount + fee <= available) return null;
  return `Solde SasPay ${name} insuffisant : ${formatPayoutAmount(Math.floor(available), currency)} disponibles, ${formatPayoutAmount(t.amount + fee, currency)} nécessaires${fee ? " frais compris" : ""}.`;
}

async function saspayRead(key: string, id: string, f: typeof fetch): Promise<ReadResult> {
  const r = await http(`${saspayBase(key)}/payouts/${encodeURIComponent(id)}/verify/`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `SasPay (${r.status}).` };
  const d = obj(r.json.data ?? r.json);
  return { ok: true, payout: saspayPayout(d, id) };
}

async function saspayBalances(key: string, f: typeof fetch): Promise<BalancesResult> {
  // Un portefeuille par pays (27 au 08/12/2026), paginés par 10 : la Côte
  // d'Ivoire tombait hors de la 1re page. Tout en une page.
  // ponytail: page_size=100, suivre `next` si SasPay dépasse 100 pays.
  const r = await http(`${saspayBase(key)}/merchant-balances/?page_size=100`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `SasPay (${r.status}).` };
  // Forme relevée le 08/12/2026 : data.results[] { country, currency,
  // available_amount: "500.00", pending_amount, … } ; anciens noms en repli.
  const list = (Array.isArray(r.json.data) ? r.json.data : obj(r.json.data).results ?? r.json.results ?? []) as unknown[];
  const pending = new Map(sumBalances(list, "pending_amount").map((p) => [p.currency, p.amount]));
  for (const field of ["available_amount", "available_balance", "balance", "amount"]) {
    const b = sumBalances(list, field).map((x): Balance => {
      const waiting = pending.get(x.currency);
      return waiting ? { ...x, pending: waiting } : x;
    });
    // Devises vides masquées (27 portefeuilles à 0) ; tout à 0 → 0 XOF.
    if (b.length) return { ok: true, balances: nonZeroBalances(b) };
  }
  return { ok: true, balances: [] };
}

/** Soldes non nuls ; s'ils sont tous nuls, le XOF (ou le 1er) à 0. Pure (testée). */
export function nonZeroBalances(b: Balance[]): Balance[] {
  const kept = b.filter((x) => x.amount !== 0 || x.pending);
  return kept.length ? kept : [b.find((x) => x.currency === "XOF") ?? b[0]];
}

// ── Paystack (OpenAPI PaystackOSS : /transferrecipient puis /transfer) ───────

const PAYSTACK = "https://api.paystack.co";

/** Statut d'un virement Paystack → statut normalisé + motif. Pure (testée). */
export function mapPaystackStatus(raw: string | null): { status: string; reason: string | null } {
  switch (raw) {
    case "success":
      return { status: "succeeded", reason: null };
    case "reversed":
      return { status: "reversed", reason: null };
    case "failed":
    case "rejected":
    case "blocked":
    case "abandoned":
      return { status: "failed", reason: `Virement Paystack ${raw}.` };
    case "otp":
      return {
        status: "processing",
        reason: "Paystack attend un code OTP : validez le virement dans votre tableau de bord ou désactivez l'OTP des virements.",
      };
    default:
      return { status: "processing", reason: null };
  }
}

/** Opérateur mobile money dont le nom contient un des mots (« mtn », « m-pesa|mpesa »). Pure (testée). */
export function pickPaystackBank(banks: unknown[], code: string): string | null {
  const words = code.toLowerCase().split("|");
  for (const b of banks) {
    const o = obj(b);
    const name = (str(o.name) ?? "").toLowerCase();
    if (words.some((w) => name.includes(w))) return str(o.code);
  }
  return null;
}

async function paystackSend(key: string, t: PayoutTarget, f: typeof fetch): Promise<SendResult> {
  const cur = t.country.currency;
  const banks = await http(`${PAYSTACK}/bank?currency=${cur}&type=mobile_money`, { method: "GET", key }, f);
  if (!banks.json || banks.status >= 400) {
    return { ok: false, error: apiMessage(banks.json) ?? `Paystack (${banks.status}).`, ambiguous: false };
  }
  const bankCode = pickPaystackBank((banks.json.data as unknown[]) ?? [], t.method.code);
  if (!bankCode) return { ok: false, error: `${t.method.label} indisponible sur votre compte Paystack.`, ambiguous: false };

  const national = digits(t.phone).slice(t.country.dial.length);
  const rcp = await http(
    `${PAYSTACK}/transferrecipient`,
    {
      method: "POST",
      key,
      body: { type: "mobile_money", name: t.name || "Organisateur", account_number: `0${national}`, bank_code: bankCode, currency: cur },
    },
    f,
  );
  const recipient = str(obj(rcp.json?.data).recipient_code);
  if (!recipient) return { ok: false, error: apiMessage(rcp.json) ?? `Paystack (${rcp.status}).`, ambiguous: false };

  // Pas de rejeu : une référence déjà vue est refusée par Paystack, une coupure
  // ici laisse un doute → ambigu.
  const tr = await http(
    `${PAYSTACK}/transfer`,
    {
      method: "POST",
      key,
      body: { source: "balance", amount: Math.round(t.amount * 100), recipient, reference: t.reference, reason: "Retrait SafeLinkHub", currency: cur },
    },
    f,
  );
  const d = obj(tr.json?.data);
  const code = str(d.transfer_code);
  if (tr.status < 300 && code) {
    const s = mapPaystackStatus(str(d.status));
    return { ok: true, payout: { id: code, status: s.status, fee: null, failureReason: s.reason } };
  }
  return { ok: false, error: apiMessage(tr.json) ?? `Paystack (${tr.status}).`, ambiguous: tr.network };
}

async function paystackRead(key: string, id: string, f: typeof fetch): Promise<ReadResult> {
  const r = await http(`${PAYSTACK}/transfer/${encodeURIComponent(id)}`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `Paystack (${r.status}).` };
  const s = mapPaystackStatus(str(obj(r.json.data).status));
  return { ok: true, payout: { id, status: s.status, fee: null, failureReason: s.reason } };
}

async function paystackBalances(key: string, f: typeof fetch): Promise<BalancesResult> {
  const r = await http(`${PAYSTACK}/balance`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: apiMessage(r.json) ?? `Paystack (${r.status}).` };
  return { ok: true, balances: sumBalances((r.json.data as unknown[]) ?? [], "balance", 100) };
}

// ── FeexPay (docs.feexpay.me v2 — POST /payouts/public/<réseau>) ─────────────

function feexpayCreds(shopAndKey: string): { shop: string; key: string } {
  const i = shopAndKey.indexOf(":");
  return { shop: shopAndKey.slice(0, i), key: shopAndKey.slice(i + 1) };
}

/** Statut FeexPay → statut normalisé. Pure (testée). */
export function mapFeexpayPayoutStatus(raw: unknown): string {
  const s = feexpayStatus(raw);
  return s === "completed" ? "succeeded" : s === "failed" ? "failed" : "processing";
}

async function feexpaySend(creds: string, t: PayoutTarget, f: typeof fetch): Promise<SendResult> {
  const { shop, key } = feexpayCreds(creds);
  const [path, network] = t.method.code.split("#");
  const body = {
    shop,
    amount: Math.round(t.amount),
    phoneNumber: digits(t.phone),
    motif: "Retrait SafeLinkHub", // 30 caractères au plus, sans caractère spécial
    callback_info: t.reference,
    ...(network ? { network } : {}),
  };
  const r = await retrying(async () => {
    const res = await http(
      `${feexpayBase()}/payouts/public/${path}`,
      { method: "POST", key, body, headers: { "Idempotency-Key": t.reference } },
      f,
    );
    return { ...res, network: feexpayAmbiguous(res.status, res.json) };
  });
  const id = str(r.json?.reference);
  if (r.status >= 200 && r.status < 300 && id) {
    return { ok: true, payout: { id, status: mapFeexpayPayoutStatus(r.json?.status), fee: null, failureReason: str(r.json?.reason) } };
  }
  const msg = feexpayMessage(r.json);
  if (r.status === 403 && /IP/.test(`${r.json?.code} ${msg}`)) {
    return { ok: false, error: "FeexPay refuse l'IP du serveur : ajoutez-la dans « IP List » (app-v2.feexpay.me).", ambiguous: r.network };
  }
  if (/low balance/i.test(msg ?? "")) {
    return { ok: false, error: `Solde ${t.method.label} insuffisant chez FeexPay (un solde par opérateur, frais compris).`, ambiguous: r.network };
  }
  return { ok: false, error: msg ?? `FeexPay (${r.status}).`, ambiguous: r.network };
}

async function feexpayRead(creds: string, id: string, f: typeof fetch): Promise<ReadResult> {
  const { key } = feexpayCreds(creds);
  const r = await http(`${feexpayBase()}/payouts/status/public/${encodeURIComponent(id)}`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: feexpayMessage(r.json) ?? `FeexPay (${r.status}).` };
  return { ok: true, payout: { id, status: mapFeexpayPayoutStatus(r.json.status), fee: null, failureReason: str(r.json.reason) } };
}

async function feexpayBalances(creds: string, f: typeof fetch): Promise<BalancesResult> {
  const { shop, key } = feexpayCreds(creds);
  const r = await http(`${feexpayBase()}/balance/public/getByShop/${encodeURIComponent(shop)}`, { method: "GET", key }, f);
  if (!r.json || r.status >= 400) return { ok: false, error: feexpayMessage(r.json) ?? `FeexPay (${r.status}).` };
  // Forme documentée : data.data.balances { "MTN CI": 0, "WAVE CI": 1200, … }.
  const outer = obj(r.json.data);
  const raw = obj(outer.data).balances ?? outer.balances ?? r.json.balances;
  if (!raw) return { ok: false, error: "Solde FeexPay illisible." };
  const balances = Object.entries(obj(raw)).flatMap(([label, v]): Balance[] => {
    const amount = num(v);
    return amount ? [{ label, amount, currency: label.endsWith(" CG") ? "XAF" : "XOF" }] : [];
  });
  return { ok: true, balances: balances.length ? balances : [{ currency: "XOF", amount: 0 }] };
}

// ── Aiguillage ───────────────────────────────────────────────────────────────

export async function sendPayout(provider: string, key: string, t: PayoutTarget, f: typeof fetch = fetch): Promise<SendResult> {
  switch (provider) {
    case "genius_pay":
      return createPayout(
        key,
        {
          reference: t.reference,
          amount: t.amount,
          currency: t.country.currency,
          countryCode: t.country.iso2,
          phone: t.phone,
          operator: t.method.code,
          kind: t.method.kind,
          name: t.name,
        },
        f,
      );
    case "pawapay":
      return pawapaySend(key, t, f);
    case "saspay":
      return saspaySend(key, t, f);
    case "paystack":
      return paystackSend(key, t, f);
    case "feexpay":
      return feexpaySend(key, t, f);
    default:
      return { ok: false, error: `Fournisseur inconnu : ${provider}.`, ambiguous: false };
  }
}

/**
 * Retrouve un retrait dont la réponse s'est perdue ; null = pas trouvé, on ne
 * conclut rien. GeniusPay et SasPay : ailleurs, le superadmin tranche.
 */
export async function findLostPayout(provider: string, key: string, reference: string, f: typeof fetch = fetch): Promise<ProviderPayout | null> {
  if (provider === "saspay") return saspayFind(key, reference, f);
  if (provider !== "genius_pay") return null;
  const r = await findPayoutByReference(key, reference, f);
  return r.ok ? r.payout : null;
}

export async function readPayout(provider: string, key: string, id: string, f: typeof fetch = fetch): Promise<ReadResult> {
  switch (provider) {
    case "genius_pay":
      return getPayout(key, id, f);
    case "pawapay":
      return pawapayRead(key, id, f);
    case "saspay":
      return saspayRead(key, id, f);
    case "paystack":
      return paystackRead(key, id, f);
    case "feexpay":
      return feexpayRead(key, id, f);
    default:
      return { ok: false, error: `Fournisseur inconnu : ${provider}.` };
  }
}

export async function readBalances(provider: string, key: string, f: typeof fetch = fetch): Promise<BalancesResult> {
  switch (provider) {
    case "genius_pay": {
      const r = await getPayoutWalletBalance(key, f);
      if (!r.ok) return r;
      return { ok: true, balances: r.available === null ? [] : [{ currency: "XOF", amount: r.available }] };
    }
    case "pawapay":
      return pawapayBalances(key, f);
    case "saspay":
      return saspayBalances(key, f);
    case "paystack":
      return paystackBalances(key, f);
    case "feexpay":
      return feexpayBalances(key, f);
    default:
      return { ok: false, error: `Fournisseur inconnu : ${provider}.` };
  }
}
