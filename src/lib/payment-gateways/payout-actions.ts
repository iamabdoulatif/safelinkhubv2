"use server";

// Retrait des gains d'un organisateur — actions du flux (voir payout-flow.ts) :
//   demande → MFA (code TOTP) → KYC (cumul retiré) → score antifraude
//   → approbation superadmin si score élevé → réserve annulable → exécution (cron).
// Côté org : capacité « billing » (administrateurs). Côté approbation : superadmin.

import { revalidatePath } from "next/cache";
import { and, avg, count, desc, eq, gte, inArray, ne, notInArray, sum } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, orgPayouts, payoutSettings, users } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { verifyTotpCode } from "@/lib/auth/mfa";
import { decideKycGate, getKycStatus, KYC_THRESHOLD_FCFA } from "@/lib/kyc/gate";
import {
  FCFA_CURRENCIES,
  findPayoutDestination,
  formatPayoutAmount,
  normalizePayoutPhone,
  PAYOUT_PROVIDER_LABELS,
  type PayoutProviderId,
  parseTopupTarget,
  topupProvidersFor,
} from "./payout-catalog";
import { getOrgPayoutCreds, listOrgPayoutProviders, readBalances, saspayShortfall, type Balance } from "./payout-providers";
import { holdHoursFor, scorePayout } from "./payout-risk";
import { getOrgFees, type Fee } from "./fees";
import { BLOCKING_PAYOUTS, commissionPossible, feeKey, commissionToday, parseCommissionPercent, periodProblem, payoutCommission, savedAccounts, type PayoutAccount } from "./payout-view";
import { getPayoutCommissionBps } from "./payout-commission";
import { finalizePayout, logPayoutEvent, notifyAwaitingApproval, notifyRejected, notifyScheduled } from "./payout-flow";

const MIN_PAYOUT = 100;
const PAGE = "/admin/float";
/** Ne comptent ni dans le cumul KYC ni dans les rafales. */
const VOID = ["rejected", "cancelled", "failed", "reversed"];

export type PayoutRow = {
  id: string;
  amountFcfa: number;
  feeFcfa: number | null;
  commissionFcfa: number;
  currency: string;
  provider: string;
  countryCode: string;
  phone: string;
  operator: string;
  status: string;
  purpose: string;
  failureReason: string | null;
  releaseAt: Date | null;
  decidedAt: Date | null;
  createdAt: Date;
};

export type ProviderBalance = { provider: PayoutProviderId; balances: Balance[]; error: string | null };

export type PayoutPanel =
  | { configured: false; mfaEnabled: boolean }
  | {
      configured: true;
      mfaEnabled: boolean;
      providers: ProviderBalance[];
      /** Fournisseurs qui peuvent recharger le portefeuille SafeLinkHub (vide = option masquée). */
      topupProviders: PayoutProviderId[];
      /** Pays et moyen du numéro de réception SafeLinkHub, pour annoncer les frais d'une recharge. */
      topupTo: { iso2: string; methodId: string } | null;
      /** Commission de la plateforme, en centièmes de pour cent. 0 : retraits gratuits. */
      commissionBps: number;
      /** Frais de retrait connus, par `feeKey`. */
      fees: Record<string, Fee[]>;
      /** Comptes ayant déjà reçu un retrait. */
      accounts: PayoutAccount[];
      payouts: PayoutRow[];
    };

/** Données de la section « Retrait des gains » ; null = pas le droit. */
export async function getPayoutPanel(): Promise<PayoutPanel | null> {
  const session = await requireCapability("billing");
  if (!session) return null;
  const db = getDb();
  const ids = await listOrgPayoutProviders(session.orgId);
  if (!ids.length) {
    const [me] = await db.select({ mfa: users.mfaEnabled }).from(users).where(eq(users.id, session.userId)).limit(1);
    return { configured: false, mfaEnabled: Boolean(me?.mfa) };
  }

  const [rows, [me], providers, fees, paid, commissionBps] = await Promise.all([
    db.select().from(orgPayouts).where(and(eq(orgPayouts.orgId, session.orgId), ne(orgPayouts.purpose, "commission"))).orderBy(desc(orgPayouts.createdAt)).limit(20),
    db.select({ mfa: users.mfaEnabled }).from(users).where(eq(users.id, session.userId)).limit(1),
    Promise.all(
      ids.map(async (provider): Promise<ProviderBalance> => {
        const key = await getOrgPayoutCreds(session.orgId, provider);
        const r = key ? await readBalances(provider, key) : { ok: false as const, error: "Clé illisible." };
        return { provider, balances: r.ok ? r.balances : [], error: r.ok ? null : r.error };
      }),
    ),
    getOrgFees(session.orgId),
    db
      .select()
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), eq(orgPayouts.status, "succeeded"), eq(orgPayouts.purpose, "withdrawal")))
      .orderBy(desc(orgPayouts.createdAt))
      .limit(100),
    commissionBpsFor(session.role),
  ]);
  const topup = parseTopupTarget(process.env.WALLET_TOPUP_PAYOUT_TO);
  return {
    configured: true,
    mfaEnabled: Boolean(me?.mfa),
    providers,
    topupProviders: topupProvidersFor(topup, ids),
    topupTo: topup && { iso2: topup.iso2, methodId: topup.methodId },
    commissionBps,
    fees: Object.fromEntries(
      fees.flatMap((f) => f.countries.flatMap((c) => c.rows.filter((r) => r.payout.length).map((r) => [feeKey(f.provider, c.iso2, r.method), r.payout]))),
    ),
    accounts: savedAccounts(paid),
    // Le score et ses motifs restent côté superadmin : les montrer aiderait à les contourner.
    payouts: rows.map((r) => ({
      id: r.id,
      amountFcfa: r.amountFcfa,
      feeFcfa: r.feeFcfa,
      commissionFcfa: r.commissionFcfa,
      currency: r.currency,
      provider: r.provider,
      countryCode: r.countryCode,
      phone: r.phone,
      operator: r.operator,
      status: r.status,
      purpose: r.purpose,
      failureReason: r.failureReason,
      releaseAt: r.releaseAt,
      decidedAt: r.decidedAt,
      createdAt: r.createdAt,
    })),
  };
}

/** Le super-admin ne se verse pas de commission à lui-même. */
async function commissionBpsFor(role: string): Promise<number> {
  return isSuperAdmin(role) ? 0 : getPayoutCommissionBps();
}

export type PayoutState = { ok: true; message: string } | { ok: false; error: string } | undefined;

export async function requestPayout(_prev: PayoutState, formData: FormData): Promise<PayoutState> {
  const session = await requireCapability("billing");
  if (!session) return { ok: false, error: "Réservé aux administrateurs de l'organisation." };

  const amount = Number(String(formData.get("amount") ?? "").replace(/\s/g, ""));
  const provider = String(formData.get("provider") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  // Recharge du portefeuille : la destination est le numéro de réception
  // SafeLinkHub, fixé côté serveur — jamais lu dans le formulaire.
  const purpose = formData.get("purpose") === "wallet_topup" ? "wallet_topup" : "withdrawal";
  const target = purpose === "wallet_topup" ? parseTopupTarget(process.env.WALLET_TOPUP_PAYOUT_TO) : null;
  if (purpose === "wallet_topup" && !topupProvidersFor(target, [provider as PayoutProviderId]).length) {
    return { ok: false, error: "La recharge du portefeuille depuis vos gains n'est pas disponible avec ce fournisseur." };
  }
  const countryCode = target ? target.iso2 : String(formData.get("country") ?? "");
  const operator = target ? target.methodId : String(formData.get("method") ?? "");
  const name = target ? "SafeLinkHub" : String(formData.get("name") ?? "").trim().slice(0, 80);

  const dest = findPayoutDestination(provider, countryCode, operator);
  if (!dest) return { ok: false, error: "Choisissez un fournisseur, un pays et un moyen de réception." };
  const { currency } = dest.country;
  const phone = normalizePayoutPhone(target ? target.phone : String(formData.get("phone") ?? ""), dest.country);
  if (!Number.isInteger(amount) || amount < MIN_PAYOUT) {
    return { ok: false, error: `Montant invalide (nombre entier, ${MIN_PAYOUT} minimum).` };
  }
  if (!phone) return { ok: false, error: `Numéro invalide pour ${dest.country.name} (indicatif +${dest.country.dial}).` };

  const db = getDb();

  // ── MFA : code TOTP de l'application d'authentification, obligatoire ──────
  const [user] = await db
    .select({ mfaEnabled: users.mfaEnabled, secret: users.mfaSecretEncrypted })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!user?.mfaEnabled || !user.secret) {
    return { ok: false, error: "Activez la double authentification (Profil → Sécurité) pour retirer vos gains." };
  }
  if (!/^\d{6}$/.test(code) || !verifyTotpCode(user.secret, code)) {
    return { ok: false, error: "Code de double authentification incorrect." };
  }

  const creds = await getOrgPayoutCreds(session.orgId, provider);
  if (!creds) {
    return { ok: false, error: `Renseignez d'abord la clé payout dans la carte ${PAYOUT_PROVIDER_LABELS[provider as PayoutProviderId]}.` };
  }

  const [open] = await db
    .select({ status: orgPayouts.status })
    .from(orgPayouts)
    .where(and(eq(orgPayouts.orgId, session.orgId), ne(orgPayouts.purpose, "commission"), inArray(orgPayouts.status, BLOCKING_PAYOUTS)))
    .limit(1);
  if (open?.status === "unknown") {
    return { ok: false, error: "Un retrait précédent n'est pas encore confirmé par le fournisseur. Nous le vérifions : attendez le résultat pour ne pas être débité deux fois." };
  }
  if (open) return { ok: false, error: "Un retrait est déjà en attente. Attendez son exécution ou annulez-le." };

  // Commission recalculée ici : le navigateur ne renvoie que ce qu'il a AFFICHÉ.
  const bps = purpose === "withdrawal" ? await commissionBpsFor(session.role) : 0;
  const commission = commissionPossible(provider, countryCode, operator, parseTopupTarget(process.env.WALLET_TOPUP_PAYOUT_TO)) ? payoutCommission(amount, bps) : 0;
  if (Number(formData.get("commission") ?? 0) !== commission) {
    revalidatePath(PAGE);
    return { ok: false, error: "La commission sur les retraits vient de changer. Vérifiez le récapitulatif, puis validez de nouveau." };
  }

  // Solde insuffisant : le dire maintenant, pas après la validation et la réserve.
  // Solde illisible → on laisse passer, le fournisseur tranchera.
  if (provider === "genius_pay" && currency === "XOF") {
    const wallet = await readBalances(provider, creds);
    const available = wallet.ok ? wallet.balances[0]?.amount : undefined;
    if (available !== undefined && amount + commission > available) {
      return { ok: false, error: `Solde du wallet de retrait insuffisant : ${formatPayoutAmount(Math.floor(available), currency)} disponibles. Alimentez-le depuis votre tableau de bord Genius Pay.` };
    }
  }
  if (provider === "saspay") {
    const shortfall = await saspayShortfall(creds, { ...dest, amount: amount + commission });
    if (shortfall) return { ok: false, error: shortfall };
  }

  // ── Faits pour le KYC et le score ─────────────────────────────────────────
  const since = new Date(Date.now() - 24 * 3600_000);
  // Cumuls et moyennes en XOF seulement : additionner des GHS à des XOF n'a pas de sens.
  const inFcfa = inArray(orgPayouts.currency, [...FCFA_CURRENCIES]);
  // Une commission n'est pas un retrait de l'organisateur.
  const notCommission = ne(orgPayouts.purpose, "commission");
  const [[org], [cumulRow], [day], [past], [paidBefore], kycStatus] = await Promise.all([
    db.select({ createdAt: organizations.createdAt }).from(organizations).where(eq(organizations.id, session.orgId)).limit(1),
    db
      .select({ total: sum(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), notCommission, inFcfa, notInArray(orgPayouts.status, VOID))),
    db
      .select({ n: count(), total: sum(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), notCommission, inFcfa, notInArray(orgPayouts.status, VOID), gte(orgPayouts.createdAt, since))),
    db
      .select({ avg: avg(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), notCommission, inFcfa, eq(orgPayouts.status, "succeeded"))),
    db
      .select({ id: orgPayouts.id })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), eq(orgPayouts.phone, phone), eq(orgPayouts.status, "succeeded")))
      .limit(1),
    getKycStatus(session.orgId),
  ]);
  const cumul = cumulRow?.total ?? 0;

  const foreignCurrency = !FCFA_CURRENCIES.has(currency);
  // Hors XOF : pas de seuil KYC applicable, mais validation manuelle forcée par le score.
  const gate = decideKycGate({ cumulPrecedentFcfa: cumul, montantFcfa: foreignCurrency ? 0 : amount, kycStatus });
  if (!gate.ok) {
    return {
      ok: false,
      error: `Au-delà de ${KYC_THRESHOLD_FCFA.toLocaleString("fr-FR")} XOF retirés au total, la vérification d'identité doit être validée. Ouvrez « Vérification » dans votre espace.`,
    };
  }

  const risk = scorePayout({
    amountFcfa: amount,
    newBeneficiary: !paidBefore,
    orgAgeDays: org ? (Date.now() - org.createdAt.getTime()) / 86_400_000 : 0,
    countLast24h: day?.n ?? 0,
    amountLast24h: day?.total ?? 0,
    avgPastFcfa: past?.avg ? past.avg : null,
    kycApproved: kycStatus === "approved",
    foreignCurrency,
  });

  const now = new Date();
  const [row] = await db
    .insert(orgPayouts)
    .values({
      orgId: session.orgId,
      amountFcfa: amount,
      commissionFcfa: commission,
      phone,
      operator,
      provider,
      countryCode,
      currency,
      purpose,
      beneficiaryName: name || null,
      requestedBy: session.userId,
      riskScore: risk.score,
      riskReasons: risk.reasons,
      mfaVerifiedAt: now,
      // Toute demande attend la validation du superadmin (décision du 06/12/2026).
      status: "awaiting_approval",
      releaseAt: null,
    })
    .returning();

  await logPayoutEvent(row, "requested", session.userId, { amount, commission, currency, provider, country: countryCode, operator, phone, score: risk.score, reasons: risk.reasons });
  await logPayoutEvent(row, "mfa_verified", session.userId);
  await logPayoutEvent(row, "awaiting_approval", null, { score: risk.score });
  await notifyAwaitingApproval(row);
  console.info("[payout] demande", { orgId: session.orgId, payoutId: row.id, amount, score: risk.score, status: row.status });
  revalidatePath(PAGE);

  return {
    ok: true,
    message: `${purpose === "wallet_topup" ? "Recharge" : "Demande"} de ${formatPayoutAmount(amount, currency)} enregistrée : elle sera vérifiée par notre équipe, puis exécutée après une courte réserve pendant laquelle vous pourrez l'annuler.`,
  };
}

/** Annulation par l'organisation, tant que le retrait n'est pas parti. */
export async function cancelPayout(payoutId: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireCapability("billing");
  if (!session) return { ok: false, error: "Réservé aux administrateurs de l'organisation." };
  const [row] = await getDb()
    .update(orgPayouts)
    .set({ status: "cancelled", updatedAt: new Date(), completedAt: new Date() })
    .where(
      and(
        eq(orgPayouts.id, payoutId),
        eq(orgPayouts.orgId, session.orgId),
        ne(orgPayouts.purpose, "commission"),
        inArray(orgPayouts.status, ["awaiting_approval", "scheduled"]),
      ),
    )
    .returning();
  if (!row) return { ok: false, error: "Ce retrait ne peut plus être annulé." };
  await logPayoutEvent(row, "cancelled", session.userId);
  revalidatePath(PAGE);
  return { ok: true };
}

// ── Superadmin : file d'approbation ─────────────────────────────────────────

async function requireSuperadmin() {
  const session = await getSession();
  return session && isSuperAdmin(session.role) ? session : null;
}

/** Commission sur les retraits, en pour cent (« 1,5 »). S'applique aux prochaines demandes. */
export async function setPayoutCommission(
  percent: string,
  period?: { from: string; to: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireSuperadmin();
  if (!session) return { ok: false, error: "Réservé au superadmin." };
  const bps = parseCommissionPercent(String(percent ?? ""));
  if (bps === null) return { ok: false, error: "Indiquez un pourcentage entre 0 et 20, avec deux décimales au plus." };
  if (!period) return saveCommission({ commissionBps: bps }, session.userId);
  const [from, to] = [String(period.from), String(period.to)];
  const problem = periodProblem(from, to, commissionToday());
  if (problem) return { ok: false, error: problem };
  return saveCommission({ periodBps: bps, periodFrom: from, periodTo: to }, session.userId);
}

/** Retire la période : le taux permanent s'applique de nouveau aussitôt. */
export async function clearCommissionPeriod(): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireSuperadmin();
  if (!session) return { ok: false, error: "Réservé au superadmin." };
  return saveCommission({ periodBps: null, periodFrom: null, periodTo: null }, session.userId);
}

async function saveCommission(change: Partial<typeof payoutSettings.$inferInsert>, by: string): Promise<{ ok: true }> {
  const row = { ...change, updatedBy: by, updatedAt: new Date() };
  await getDb().insert(payoutSettings).values({ id: 1, ...row }).onConflictDoUpdate({ target: payoutSettings.id, set: row });
  console.info("[payout] commission", { ...change, by });
  revalidatePath(PAGE);
  revalidatePath("/admin/payouts");
  return { ok: true };
}

export type ReviewRow = {
  id: string;
  orgName: string;
  amountFcfa: number;
  commissionFcfa: number;
  currency: string;
  provider: string;
  countryCode: string;
  phone: string;
  operator: string;
  purpose: string;
  status: string;
  riskScore: number | null;
  riskReasons: string[];
  releaseAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
};

export async function listPayoutsForReview(): Promise<{ awaiting: ReviewRow[]; unknown: ReviewRow[] } | null> {
  if (!(await requireSuperadmin())) return null;
  const db = getDb();
  const cols = {
    id: orgPayouts.id,
    orgName: organizations.name,
    amountFcfa: orgPayouts.amountFcfa,
    commissionFcfa: orgPayouts.commissionFcfa,
    currency: orgPayouts.currency,
    provider: orgPayouts.provider,
    countryCode: orgPayouts.countryCode,
    phone: orgPayouts.phone,
    operator: orgPayouts.operator,
    purpose: orgPayouts.purpose,
    status: orgPayouts.status,
    riskScore: orgPayouts.riskScore,
    riskReasons: orgPayouts.riskReasons,
    releaseAt: orgPayouts.releaseAt,
    failureReason: orgPayouts.failureReason,
    createdAt: orgPayouts.createdAt,
  };
  // L'historique complet (paginé, filtrable) vit dans payout-history.ts.
  const found = await db.select(cols).from(orgPayouts).innerJoin(organizations, eq(organizations.id, orgPayouts.orgId)).where(inArray(orgPayouts.status, ["awaiting_approval", "unknown"])).orderBy(orgPayouts.createdAt);
  const rows = found.map((r): ReviewRow => ({ ...r, riskReasons: r.riskReasons ?? [] }));
  return { awaiting: rows.filter((r) => r.status === "awaiting_approval"), unknown: rows.filter((r) => r.status === "unknown") };
}

/** Tranche un retrait au sort inconnu, après vérification dans le tableau de bord du fournisseur. */
export async function resolveUnknownPayout(payoutId: string, paid: boolean): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSuperadmin();
  if (!session) return { ok: false, error: "Réservé au superadmin." };
  const now = new Date();
  const [row] = await getDb()
    .update(orgPayouts)
    .set({
      status: paid ? "succeeded" : "failed",
      failureReason: paid ? null : "Vérifié chez le fournisseur : rien n'a été versé.",
      decidedBy: session.userId,
      decidedAt: now,
      updatedAt: now,
      completedAt: now,
    })
    .where(and(eq(orgPayouts.id, payoutId), eq(orgPayouts.status, "unknown")))
    .returning();
  if (!row) return { ok: false, error: "Déjà traité." };
  await logPayoutEvent(row, "resolved_by_admin", session.userId, { paid });
  await finalizePayout(row);
  revalidatePath("/admin/payouts");
  return { ok: true };
}

export async function decidePayout(
  payoutId: string,
  decision: "approve" | "reject",
  reason = "",
): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSuperadmin();
  if (!session) return { ok: false, error: "Réservé au superadmin." };
  const db = getDb();
  const now = new Date();
  if (decision === "approve") {
    // Réserve après approbation, selon le score (1 h ou 24 h) : laisse au
    // titulaire le temps d'annuler si son compte a été compromis — il est
    // prévenu par e-mail.
    const [pendingRow] = await db
      .select({ riskScore: orgPayouts.riskScore })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.id, payoutId), eq(orgPayouts.status, "awaiting_approval")));
    if (!pendingRow) return { ok: false, error: "Déjà traité." };
    const holdHours = holdHoursFor(pendingRow.riskScore ?? 100);
    const [row] = await db
      .update(orgPayouts)
      .set({ status: "scheduled", decidedBy: session.userId, decidedAt: now, releaseAt: new Date(now.getTime() + holdHours * 3600_000), updatedAt: now })
      .where(and(eq(orgPayouts.id, payoutId), eq(orgPayouts.status, "awaiting_approval")))
      .returning();
    if (!row) return { ok: false, error: "Déjà traité." };
    await logPayoutEvent(row, "approved", session.userId, { releaseAt: row.releaseAt });
    await notifyScheduled(row);
  } else {
    const motif = reason.trim().slice(0, 300) || "Demande non conforme.";
    const [row] = await db
      .update(orgPayouts)
      .set({ status: "rejected", decidedBy: session.userId, decidedAt: now, failureReason: motif, updatedAt: now, completedAt: now })
      .where(and(eq(orgPayouts.id, payoutId), eq(orgPayouts.status, "awaiting_approval")))
      .returning();
    if (!row) return { ok: false, error: "Déjà traité." };
    await logPayoutEvent(row, "rejected", session.userId, { reason: motif });
    await notifyRejected(row, motif);
  }
  revalidatePath("/admin/payouts");
  return { ok: true };
}
