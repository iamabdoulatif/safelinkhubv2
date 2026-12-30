// Retrait des gains d'un organisateur — GeniusPay Payouts (api.geniuspay.ci/v2,
// doc : docs.geniuspay.ci/geniuspay-v3-guide-ia.md § 8).
//
// L'argent part du « wallet payout » du compte GeniusPay DE L'ORGANISATEUR vers
// son mobile money. SafeLinkHub ne détient jamais les fonds : il relaie la
// demande avec la clé payout de l'org.
//
// Contraintes de la doc :
//  - Auth UNIQUEMENT `Authorization: Bearer pk_payout_…` (Dashboard → Payout),
//    à traiter comme un secret malgré le préfixe pk_. Les clés sk_/pk_live_
//    sont refusées (401).
//  - Pas de Sandbox : tester en Live sur de petits montants.
//  - Le wallet payout s'approvisionne depuis le dashboard GeniusPay (ou par
//    des paiements créés avec purpose: "payout").
//  - Aucun webhook payout documenté en Live → suivi par GET /v2/payouts/{id}.

const BASE_URL = "https://api.geniuspay.ci/v2";

/** Statuts finaux de la doc (failed = montant recrédité au wallet). */
export const FINAL_PAYOUT_STATUSES = new Set(["succeeded", "failed", "cancelled", "reversed"]);
export const PAYOUT_KEY_RE = /^pk_payout_\S+$/;

export type PayoutRecord = {
  id: string;
  status: string;
  fee: number | null;
  failureReason: string | null;
};

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function num(v: unknown): number | null {
  return v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
}
function unwrap(json: Record<string, unknown>): Record<string, unknown> {
  return (json.data && typeof json.data === "object" ? json.data : json) as Record<string, unknown>;
}

/** Statut inattendu → « processing », pour que le cron continue de le suivre. */
function normalizeStatus(raw: string): string {
  if (raw === "completed" || raw === "success") return "succeeded";
  return raw === "pending" || FINAL_PAYOUT_STATUSES.has(raw) ? raw : "processing";
}

/** Réponse payout (création ou lecture) → enregistrement. Pure (testée). */
export function parsePayout(json: Record<string, unknown>): PayoutRecord | null {
  const d = unwrap(json);
  const id = str(d.id);
  if (!id) return null;
  return {
    id,
    status: normalizeStatus((str(d.status) ?? "pending").toLowerCase()),
    fee: num(d.fee),
    failureReason: str(d.failure_reason),
  };
}

/** Solde du wallet payout : forme non documentée → lecture défensive. Pure (testée). */
export function parseWalletBalance(json: Record<string, unknown>): number | null {
  const d = unwrap(json);
  for (const k of ["available", "available_balance", "balance", "amount"]) {
    const n = num(d[k]);
    if (n !== null) return n;
  }
  return null;
}

/** Message d'erreur lisible, avec les cas propres aux payouts (doc § 8). Pure (testée). */
export function payoutErrorMessage(status: number, json: Record<string, unknown> | null): string {
  const raw = json?.error ?? json?.message;
  const api =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).message === "string"
        ? String((raw as Record<string, unknown>).message)
        : null;
  const known: Record<number, string> = {
    401: "Clé payout refusée : utilisez la clé pk_payout_… (GeniusPay → Payout).",
    402: "Solde du wallet payout insuffisant.",
    403: "Retraits bloqués sur ce compte GeniusPay.",
    423: "Retrait retenu pour vérification par GeniusPay (rien n'a été débité).",
    422: "Pas assez de liquidité sur ce corridor (opérateur + pays) : GeniusPay réserve le wallet payout par corridor — retirez vers l'opérateur qui a encaissé vos ventes « payout », ou réessayez plus tard.",
    429: "Plafond de retrait atteint.",
    503: "Aucun opérateur disponible pour le moment, réessayez plus tard.",
  };
  const base = known[status] ?? `Erreur GeniusPay (${status}).`;
  return api && !known[status] ? api : api ? `${base} (${api})` : base;
}

type CallResult =
  | { ok: true; json: Record<string, unknown> }
  | { ok: false; status: number; json: Record<string, unknown> | null; network: boolean; error: string };

async function call(
  key: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string },
  fetchImpl: typeof fetch,
): Promise<CallResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${BASE_URL}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return { ok: false, status: 0, json: null, network: true, error: e instanceof Error ? e.message : "GeniusPay injoignable." };
  }
  const text = await res.text().catch(() => "");
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* non-JSON */
  }
  if (res.ok && json) return { ok: true, json };
  // 5xx / page HTML : on ne sait pas si la demande a été prise en compte.
  const network = res.status >= 500 || !json;
  return { ok: false, status: res.status, json, network, error: payoutErrorMessage(res.status, json) };
}

/**
 * POST /v2/payouts. `reference` sert aussi de clé d'idempotence : une reprise
 * après coupure réseau renvoie le MÊME payout au lieu d'en créer un second.
 * `ambiguous` = on ne sait pas si GeniusPay a pris la demande.
 */
export async function createPayout(
  key: string,
  input: {
    reference: string;
    amount: number;
    currency: string;
    countryCode: string;
    phone: string;
    operator: string;
    /** "card" = carte Djamo (beneficiary.type "djamo", sans opérateur). */
    kind: "mobile_money" | "card";
    name?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payout: PayoutRecord } | { ok: false; error: string; ambiguous: boolean }> {
  const body = {
    reference: input.reference,
    amount: Math.round(input.amount),
    currency: input.currency,
    beneficiary: {
      type: input.kind === "card" ? "djamo" : "mobile_money",
      country_code: input.countryCode,
      phone_number: input.phone,
      ...(input.kind === "card" ? {} : { operator: input.operator }),
      ...(input.name ? { name: input.name } : {}),
    },
    idempotency_key: input.reference,
    metadata: { source: "safelinkhub" },
  };
  let last: CallResult | null = null;
  // Après une coupure, plus aucun refus n'est net : le premier envoi a pu être
  // pris, et c'est lui qui rend le second « doublon » (409) ou à découvert (402).
  let doubt = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 800 * attempt));
    last = await call(key, "/payouts", { method: "POST", body, idempotencyKey: input.reference }, fetchImpl);
    if (last.ok || !last.network) break; // réponse nette : pas de reprise
    doubt = true;
  }
  if (last!.ok) {
    const payout = parsePayout(last!.json);
    return payout ? { ok: true, payout } : { ok: false, error: "Réponse GeniusPay incomplète.", ambiguous: true };
  }
  // 423 : retenu par GeniusPay, qui peut encore le libérer.
  return { ok: false, error: last!.error, ambiguous: doubt || last!.status === 423 };
}

/**
 * Retrouve un payout par NOTRE référence dans GET /v2/payouts, quand la réponse
 * à la création s'est perdue. `payout: null` = absent de cette liste, ce qui ne
 * prouve PAS qu'il n'existe pas (pagination non documentée).
 */
export async function findPayoutByReference(
  key: string,
  reference: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payout: PayoutRecord | null } | { ok: false; error: string }> {
  const r = await call(key, "/payouts", { method: "GET" }, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error };
  // Enveloppe non documentée : tableau à la racine, sous `data`, ou un cran plus bas.
  const d = unwrap(r.json);
  const list = [d, d.payouts, d.items, d.results, d.data].find(Array.isArray) as Record<string, unknown>[] | undefined;
  if (!list) return { ok: false, error: "Liste des retraits GeniusPay illisible." };
  const hit = list.find((p) => p?.reference === reference);
  return { ok: true, payout: hit ? parsePayout(hit) : null };
}

export async function getPayout(
  key: string,
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payout: PayoutRecord } | { ok: false; error: string }> {
  const r = await call(key, `/payouts/${encodeURIComponent(id)}`, { method: "GET" }, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error };
  const payout = parsePayout(r.json);
  return payout ? { ok: true, payout } : { ok: false, error: "Réponse GeniusPay incomplète." };
}

export async function getPayoutWalletBalance(
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; available: number | null } | { ok: false; error: string }> {
  const r = await call(key, "/payouts/wallet/balance", { method: "GET" }, fetchImpl);
  return r.ok ? { ok: true, available: parseWalletBalance(r.json) } : { ok: false, error: r.error };
}
