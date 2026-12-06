"use server";

// Retrait des gains d'un organisateur — actions du flux (voir payout-flow.ts) :
//   demande → MFA (code TOTP) → KYC (cumul retiré) → score antifraude
//   → approbation superadmin si score élevé → réserve annulable → exécution (cron).
// Côté org : capacité « billing » (administrateurs). Côté approbation : superadmin.

import { revalidatePath } from "next/cache";
import { and, avg, count, desc, eq, gte, inArray, notInArray, sql, sum } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, orgPayouts, users } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { verifyTotpCode } from "@/lib/auth/mfa";
import { decideKycGate, getKycStatus, KYC_THRESHOLD_FCFA } from "@/lib/kyc/gate";
import { getOrgPayoutKey, getPayoutWalletBalance, normalizeCiPhone, PAYOUT_OPERATORS, type PayoutOperator } from "./geniuspay-payout";
import { HOLD_HOURS, scorePayout } from "./payout-risk";
import { logPayoutEvent, notifyAwaitingApproval, notifyRejected, notifyScheduled } from "./payout-flow";

const MIN_PAYOUT_FCFA = 100;
const PAGE = "/admin/settings/payment-gateways";
/** Demandes encore annulables / en vol : une seule à la fois par organisation. */
const OPEN = ["awaiting_approval", "scheduled", "submitting"];
/** Ne comptent ni dans le cumul KYC ni dans les rafales. */
const VOID = ["rejected", "cancelled", "failed", "reversed"];

export type PayoutRow = {
  id: string;
  amountFcfa: number;
  feeFcfa: number | null;
  phone: string;
  operator: string;
  status: string;
  failureReason: string | null;
  releaseAt: Date | null;
  createdAt: Date;
};

export type PayoutPanel =
  | { configured: false }
  | { configured: true; mfaEnabled: boolean; available: number | null; balanceError: string | null; payouts: PayoutRow[] };

/** Données de la section « Retrait des gains » ; null = pas le droit. */
export async function getPayoutPanel(): Promise<PayoutPanel | null> {
  const session = await requireCapability("billing");
  if (!session) return null;
  const key = await getOrgPayoutKey(session.orgId);
  if (!key) return { configured: false };

  const db = getDb();
  const [rows, [me], bal] = await Promise.all([
    db.select().from(orgPayouts).where(eq(orgPayouts.orgId, session.orgId)).orderBy(desc(orgPayouts.createdAt)).limit(20),
    db.select({ mfa: users.mfaEnabled }).from(users).where(eq(users.id, session.userId)).limit(1),
    getPayoutWalletBalance(key),
  ]);
  return {
    configured: true,
    mfaEnabled: Boolean(me?.mfa),
    available: bal.ok ? bal.available : null,
    balanceError: bal.ok ? null : bal.error,
    // Le score et ses motifs restent côté superadmin : les montrer aiderait à les contourner.
    payouts: rows.map((r) => ({
      id: r.id,
      amountFcfa: r.amountFcfa,
      feeFcfa: r.feeFcfa,
      phone: r.phone,
      operator: r.operator,
      status: r.status,
      failureReason: r.failureReason,
      releaseAt: r.releaseAt,
      createdAt: r.createdAt,
    })),
  };
}

export type PayoutState = { ok: true; message: string } | { ok: false; error: string } | undefined;

export async function requestPayout(_prev: PayoutState, formData: FormData): Promise<PayoutState> {
  const session = await requireCapability("billing");
  if (!session) return { ok: false, error: "Réservé aux administrateurs de l'organisation." };

  const amount = Number(String(formData.get("amount") ?? "").replace(/\s/g, ""));
  const operator = String(formData.get("operator") ?? "") as PayoutOperator;
  const phone = normalizeCiPhone(String(formData.get("phone") ?? ""));
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");

  if (!Number.isInteger(amount) || amount < MIN_PAYOUT_FCFA) {
    return { ok: false, error: `Montant invalide (entier, ${MIN_PAYOUT_FCFA} FCFA minimum).` };
  }
  if (!PAYOUT_OPERATORS.some((o) => o.id === operator)) return { ok: false, error: "Choisissez un opérateur." };
  if (!phone) return { ok: false, error: "Numéro invalide : 10 chiffres ivoiriens (ex. 07 00 00 00 00)." };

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

  if (!(await getOrgPayoutKey(session.orgId))) {
    return { ok: false, error: "Renseignez d'abord la clé payout dans la carte GeniusPay." };
  }

  const [open] = await db
    .select({ id: orgPayouts.id })
    .from(orgPayouts)
    .where(and(eq(orgPayouts.orgId, session.orgId), inArray(orgPayouts.status, OPEN)))
    .limit(1);
  if (open) return { ok: false, error: "Un retrait est déjà en attente. Attendez son exécution ou annulez-le." };

  // ── Faits pour le KYC et le score ─────────────────────────────────────────
  const since = new Date(Date.now() - 24 * 3600_000);
  const [[org], [cumulRow], [day], [past], [paidBefore], kycStatus] = await Promise.all([
    db.select({ createdAt: organizations.createdAt }).from(organizations).where(eq(organizations.id, session.orgId)).limit(1),
    db
      .select({ total: sum(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), notInArray(orgPayouts.status, VOID))),
    db
      .select({ n: count(), total: sum(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), notInArray(orgPayouts.status, VOID), gte(orgPayouts.createdAt, since))),
    db
      .select({ avg: avg(orgPayouts.amountFcfa).mapWith(Number) })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), eq(orgPayouts.status, "succeeded"))),
    db
      .select({ id: orgPayouts.id })
      .from(orgPayouts)
      .where(and(eq(orgPayouts.orgId, session.orgId), eq(orgPayouts.phone, phone), eq(orgPayouts.status, "succeeded")))
      .limit(1),
    getKycStatus(session.orgId),
  ]);
  const cumul = cumulRow?.total ?? 0;

  const gate = decideKycGate({ cumulPrecedentFcfa: cumul, montantFcfa: amount, kycStatus });
  if (!gate.ok) {
    return {
      ok: false,
      error: `Au-delà de ${KYC_THRESHOLD_FCFA.toLocaleString("fr-FR")} FCFA retirés au total, la vérification d'identité doit être validée. Ouvrez « Vérification » dans votre espace.`,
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
  });

  const now = new Date();
  const [row] = await db
    .insert(orgPayouts)
    .values({
      orgId: session.orgId,
      amountFcfa: amount,
      phone,
      operator,
      beneficiaryName: name || null,
      requestedBy: session.userId,
      riskScore: risk.score,
      riskReasons: risk.reasons,
      mfaVerifiedAt: now,
      status: risk.requiresApproval ? "awaiting_approval" : "scheduled",
      releaseAt: risk.requiresApproval ? null : new Date(now.getTime() + risk.holdHours * 3600_000),
    })
    .returning();

  await logPayoutEvent(row, "requested", session.userId, { amount, operator, phone, score: risk.score, reasons: risk.reasons });
  await logPayoutEvent(row, "mfa_verified", session.userId);
  if (risk.requiresApproval) {
    await logPayoutEvent(row, "awaiting_approval", null, { score: risk.score });
    await notifyAwaitingApproval(row);
  } else {
    await logPayoutEvent(row, "scheduled", null, { releaseAt: row.releaseAt, holdHours: risk.holdHours });
    await notifyScheduled(row);
  }
  console.info("[payout] demande", { orgId: session.orgId, payoutId: row.id, amount, score: risk.score, status: row.status });
  revalidatePath(PAGE);

  return {
    ok: true,
    message: risk.requiresApproval
      ? `Demande de ${amount.toLocaleString("fr-FR")} FCFA enregistrée : elle sera vérifiée par notre équipe avant d'être programmée.`
      : `Retrait de ${amount.toLocaleString("fr-FR")} FCFA programmé : exécution à partir du ${row.releaseAt!.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" })}. Vous pouvez l'annuler d'ici là.`,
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

export type ReviewRow = {
  id: string;
  orgName: string;
  amountFcfa: number;
  phone: string;
  operator: string;
  status: string;
  riskScore: number | null;
  riskReasons: string[];
  releaseAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
};

export async function listPayoutsForReview(): Promise<{ awaiting: ReviewRow[]; recent: ReviewRow[] } | null> {
  if (!(await requireSuperadmin())) return null;
  const db = getDb();
  const cols = {
    id: orgPayouts.id,
    orgName: organizations.name,
    amountFcfa: orgPayouts.amountFcfa,
    phone: orgPayouts.phone,
    operator: orgPayouts.operator,
    status: orgPayouts.status,
    riskScore: orgPayouts.riskScore,
    riskReasons: orgPayouts.riskReasons,
    releaseAt: orgPayouts.releaseAt,
    failureReason: orgPayouts.failureReason,
    createdAt: orgPayouts.createdAt,
  };
  const [awaiting, recent] = await Promise.all([
    db.select(cols).from(orgPayouts).innerJoin(organizations, eq(organizations.id, orgPayouts.orgId)).where(eq(orgPayouts.status, "awaiting_approval")).orderBy(orgPayouts.createdAt),
    db.select(cols).from(orgPayouts).innerJoin(organizations, eq(organizations.id, orgPayouts.orgId)).where(sql`${orgPayouts.status} <> 'awaiting_approval'`).orderBy(desc(orgPayouts.createdAt)).limit(50),
  ]);
  const norm = (r: (typeof awaiting)[number]): ReviewRow => ({ ...r, riskReasons: r.riskReasons ?? [] });
  return { awaiting: awaiting.map(norm), recent: recent.map(norm) };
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
    // Réserve après approbation (score élevé → réserve longue) : laisse au
    // titulaire le temps d'annuler si son compte a été compromis — il est
    // prévenu par e-mail.
    const holdHours = HOLD_HOURS.medium;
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
