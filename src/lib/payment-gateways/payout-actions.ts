"use server";

// Retrait des gains d'un organisateur (GeniusPay Payouts). Réservé à la
// capacité « billing » (administrateurs), confirmé par le mot de passe du
// compte, et soumis au KYC au-delà du seuil cumulé — la règle de
// lib/kyc/gate.ts, prévue pour ce cas.

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { orgPayouts, users } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { decideKycGate, getKycStatus, KYC_THRESHOLD_FCFA } from "@/lib/kyc/gate";
import {
  createPayout,
  FINAL_PAYOUT_STATUSES,
  getOrgPayoutKey,
  getPayout,
  getPayoutWalletBalance,
  normalizeCiPhone,
  PAYOUT_OPERATORS,
  type PayoutOperator,
} from "./geniuspay-payout";

const MIN_PAYOUT_FCFA = 100;
/** Statuts qui comptent dans le cumul KYC (argent sorti ou en train de sortir). */
const COUNTED = ["submitting", "unknown", "pending", "processing", "succeeded"];

export type PayoutRow = {
  id: string;
  amountFcfa: number;
  feeFcfa: number | null;
  phone: string;
  operator: string;
  status: string;
  failureReason: string | null;
  createdAt: Date;
};

export type PayoutPanel =
  | { configured: false }
  | { configured: true; available: number | null; balanceError: string | null; payouts: PayoutRow[] };

/** Données de la section « Retrait des gains » ; null = pas le droit. */
export async function getPayoutPanel(): Promise<PayoutPanel | null> {
  const session = await requireCapability("billing");
  if (!session) return null;
  const key = await getOrgPayoutKey(session.orgId);
  if (!key) return { configured: false };

  const db = getDb();
  const list = () =>
    db
      .select()
      .from(orgPayouts)
      .where(eq(orgPayouts.orgId, session.orgId))
      .orderBy(desc(orgPayouts.createdAt))
      .limit(20);

  // Pas de webhook payout documenté en Live : on rafraîchit les retraits en
  // cours à l'affichage (GET /v2/payouts/{id}).
  let rows = await list();
  const open = rows.filter((r) => r.providerPayoutId && !FINAL_PAYOUT_STATUSES.has(r.status) && r.status !== "unknown");
  if (open.length) {
    await Promise.all(
      open.slice(0, 5).map(async (r) => {
        const res = await getPayout(key, r.providerPayoutId!);
        if (!res.ok || res.payout.status === r.status) return;
        await db
          .update(orgPayouts)
          .set({
            status: res.payout.status,
            feeFcfa: res.payout.fee ?? r.feeFcfa,
            failureReason: res.payout.failureReason,
            updatedAt: new Date(),
            ...(FINAL_PAYOUT_STATUSES.has(res.payout.status) ? { completedAt: new Date() } : {}),
          })
          .where(eq(orgPayouts.id, r.id));
      }),
    );
    rows = await list();
  }

  const bal = await getPayoutWalletBalance(key);
  return {
    configured: true,
    available: bal.ok ? bal.available : null,
    balanceError: bal.ok ? null : bal.error,
    payouts: rows.map((r) => ({
      id: r.id,
      amountFcfa: r.amountFcfa,
      feeFcfa: r.feeFcfa,
      phone: r.phone,
      operator: r.operator,
      status: r.status,
      failureReason: r.failureReason,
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
  const password = String(formData.get("password") ?? "");

  if (!Number.isInteger(amount) || amount < MIN_PAYOUT_FCFA) {
    return { ok: false, error: `Montant invalide (entier, ${MIN_PAYOUT_FCFA} FCFA minimum).` };
  }
  if (!PAYOUT_OPERATORS.some((o) => o.id === operator)) return { ok: false, error: "Choisissez un opérateur." };
  if (!phone) return { ok: false, error: "Numéro invalide : 10 chiffres ivoiriens (ex. 07 00 00 00 00)." };

  const db = getDb();
  // Le mot de passe confirme que c'est bien le titulaire du compte qui sort l'argent.
  const [user] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, session.userId)).limit(1);
  if (!user || !(await bcrypt.compare(password, user.hash))) {
    return { ok: false, error: "Mot de passe incorrect." };
  }

  const key = await getOrgPayoutKey(session.orgId);
  if (!key) return { ok: false, error: "Renseignez d'abord la clé payout dans la carte GeniusPay." };

  // Un retrait à la fois : un double clic ne doit pas sortir l'argent deux fois.
  // Borné à 2 min : une ligne restée « submitting » (processus tué entre
  // l'insertion et la réponse) ne bloque pas l'org indéfiniment.
  const [inFlight] = await db
    .select({ id: orgPayouts.id })
    .from(orgPayouts)
    .where(
      and(
        eq(orgPayouts.orgId, session.orgId),
        eq(orgPayouts.status, "submitting"),
        sql`${orgPayouts.createdAt} > now() - interval '2 minutes'`,
      ),
    )
    .limit(1);
  if (inFlight) return { ok: false, error: "Un retrait est déjà en cours d'envoi. Patientez quelques secondes." };

  const [{ cumul }] = await db
    .select({ cumul: sql<number>`coalesce(sum(${orgPayouts.amountFcfa}), 0)`.mapWith(Number) })
    .from(orgPayouts)
    .where(and(eq(orgPayouts.orgId, session.orgId), inArray(orgPayouts.status, COUNTED)));
  const gate = decideKycGate({
    cumulPrecedentFcfa: cumul,
    montantFcfa: amount,
    kycStatus: cumul + amount > KYC_THRESHOLD_FCFA ? await getKycStatus(session.orgId) : null,
  });
  if (!gate.ok) {
    return {
      ok: false,
      error: `Au-delà de ${KYC_THRESHOLD_FCFA.toLocaleString("fr-FR")} FCFA retirés au total, la vérification d'identité doit être validée. Ouvrez « Vérification » dans votre espace.`,
    };
  }

  const [row] = await db
    .insert(orgPayouts)
    .values({
      orgId: session.orgId,
      amountFcfa: amount,
      phone,
      operator,
      beneficiaryName: name || null,
      requestedBy: session.userId,
    })
    .returning({ id: orgPayouts.id });

  const res = await createPayout(key, { reference: row.id, amountFcfa: amount, phone, operator, name: name || undefined });
  if (res.ok) {
    await db
      .update(orgPayouts)
      .set({
        status: res.payout.status,
        providerPayoutId: res.payout.id,
        feeFcfa: res.payout.fee,
        failureReason: res.payout.failureReason,
        updatedAt: new Date(),
        ...(FINAL_PAYOUT_STATUSES.has(res.payout.status) ? { completedAt: new Date() } : {}),
      })
      .where(eq(orgPayouts.id, row.id));
  } else {
    // Réponse nette (402, 403…) : rien n'est parti. Réponse perdue : on ne
    // sait pas — « unknown », compté dans le cumul, à vérifier dans GeniusPay.
    await db
      .update(orgPayouts)
      .set({ status: res.ambiguous ? "unknown" : "failed", failureReason: res.error, updatedAt: new Date() })
      .where(eq(orgPayouts.id, row.id));
  }
  console.info("[payout] demande", { orgId: session.orgId, payoutId: row.id, amount, operator, ok: res.ok });
  revalidatePath("/admin/settings/payment-gateways");

  if (res.ok) {
    return { ok: true, message: `Retrait de ${amount.toLocaleString("fr-FR")} FCFA envoyé vers ${phone}.` };
  }
  return {
    ok: false,
    error: res.ambiguous
      ? `GeniusPay n'a pas confirmé la demande (${res.error}). Vérifiez dans votre tableau de bord GeniusPay avant de réessayer.`
      : res.error,
  };
}
