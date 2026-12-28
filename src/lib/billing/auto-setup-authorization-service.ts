import { after } from "next/server";
import { chargeWalletAtomically } from "@/lib/wallet/charge";
// TEMPORAIRE — logique métier de la porte d'autorisation Auto-Setup.
// Module "plain" (pas de "use server") : importable à la fois par les server
// actions (auto-setup-authorization-actions.ts), les server components
// (dashboard superadmin) et la garde de provisionHotspotStack.
// TODO: Remplacer par système de paiement intégré.

import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { autoSetupAuthorizations, routerReplacements } from "@/lib/db/schema";
import { isSuperAdmin, type SessionPayload } from "@/lib/auth/session";
import { isAutoSetupOffer, PAYMENT_METHODS, type AutoSetupOffer, type PaymentMethodId } from "./auto-setup-gate-config";
import { isReplacementAutoSetupRetry } from "@/lib/mikrotik/router-recovery";
import { INTL_PROVIDERS, type IntlProvider } from "./international-providers";
import { settleIntlPayments } from "./international-settlement";

export type AuthorizationStatus = "pending" | "approved" | "rejected";

export type AutoSetupAuthorizationRow = typeof autoSetupAuthorizations.$inferSelect;

/** A paid setup belongs to its payer, even after its first successful run. */
export function isPaidAutoSetupRetry(
  status: string,
  paidByUserId: string | null,
  currentUserId: string,
): boolean {
  return status === "approved" && paidByUserId === currentUserId;
}

/**
 * Autorisation utilisable pour lancer un auto-setup sur ce routeur :
 * approuvée et pas encore consommée. C'est le cœur de la garde.
 */
export async function findUsableAuthorization(
  routerId: string,
  userId: string,
): Promise<AutoSetupAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(autoSetupAuthorizations)
    .where(
      and(
        eq(autoSetupAuthorizations.routerId, routerId),
        eq(autoSetupAuthorizations.userId, userId),
        eq(autoSetupAuthorizations.status, "approved"),
        isNull(autoSetupAuthorizations.consumedAt),
      ),
    )
    .orderBy(desc(autoSetupAuthorizations.decidedAt))
    .limit(1);
  return row ?? null;
}

/** Paid/approved entitlement kept for retrying and repairing the same router. */
export async function findPaidAuthorization(
  routerId: string,
  userId: string,
): Promise<AutoSetupAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(autoSetupAuthorizations)
    .where(
      and(
        eq(autoSetupAuthorizations.routerId, routerId),
        eq(autoSetupAuthorizations.userId, userId),
        eq(autoSetupAuthorizations.status, "approved"),
      ),
    )
    .orderBy(desc(autoSetupAuthorizations.decidedAt))
    .limit(1);
  return row ?? null;
}

export type GateDecision =
  | {
      ok: true;
      reason: "superadmin" | "authorized" | "paid_retry" | "replacement_paid_retry";
      authorizationId?: string;
    }
  | { ok: false; reason: "not_authorized" };

/**
 * Décide si `session` peut lancer ou reprendre un auto-setup sur `routerId`.
 * Seul le compte qui a payé peut réutiliser son autorisation après consommation.
 * NE consomme rien (la première consommation se fait après un auto-setup réussi).
 */
export async function evaluateAutoSetupGate(
  session: SessionPayload | null,
  routerId: string,
): Promise<GateDecision> {
  if (isSuperAdmin(session?.role)) return { ok: true, reason: "superadmin" };
  if (!session) return { ok: false, reason: "not_authorized" };
  let auth = await findUsableAuthorization(routerId, session.userId);
  // Payé par Stripe ou Binance mais notification perdue : on relit chez eux.
  if (!auth && (await settleAutoSetupIntlPayments({ routerId })).result === "paid") {
    auth = await findUsableAuthorization(routerId, session.userId);
  }
  if (auth) return { ok: true, reason: "authorized", authorizationId: auth.id };
  const paid = await findPaidAuthorization(routerId, session.userId);
  if (paid && isPaidAutoSetupRetry(paid.status, paid.userId, session.userId)) {
    return { ok: true, reason: "paid_retry" };
  }

  const db = getDb();
  const [replacement] = await db
    .select({ sourceRouterId: routerReplacements.sourceRouterId, status: routerReplacements.status })
    .from(routerReplacements)
    .where(eq(routerReplacements.replacementRouterId, routerId))
    .limit(1);
  if (replacement) {
    const sourcePaid = await findPaidAuthorization(replacement.sourceRouterId, session.userId);
    if (
      sourcePaid &&
      isReplacementAutoSetupRetry(
        sourcePaid.status,
        sourcePaid.userId,
        session.userId,
        replacement.status,
      )
    ) {
      return { ok: true, reason: "replacement_paid_retry" };
    }
  }
  return { ok: false, reason: "not_authorized" };
}

/** Marque une autorisation comme consommée (après auto-setup réussi). */
export async function consumeAuthorization(authorizationId: string): Promise<void> {
  const db = getDb();
  await db
    .update(autoSetupAuthorizations)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(autoSetupAuthorizations.id, authorizationId),
        isNull(autoSetupAuthorizations.consumedAt),
      ),
    );
}

/**
 * État de la porte pour l'UI d'un routeur donné : autorisé ou non, et la
 * demande la plus récente (pour afficher "en attente", "refusée"…).
 */
export async function getAutoSetupGateStatusForRouter(
  session: SessionPayload | null,
  routerId: string,
): Promise<{
  superadmin: boolean;
  authorized: boolean;
  /** Offre déjà réglée : elle ne se change plus. */
  paidOffer: AutoSetupOffer | null;
  latest: AutoSetupAuthorizationRow | null;
}> {
  const superadmin = isSuperAdmin(session?.role);
  if (superadmin) return { superadmin: true, authorized: true, paidOffer: null, latest: null };
  if (!session) return { superadmin: false, authorized: false, paidOffer: null, latest: null };

  const db = getDb();
  const [latest] = await db
    .select()
    .from(autoSetupAuthorizations)
    .where(
      and(
        eq(autoSetupAuthorizations.routerId, routerId),
        eq(autoSetupAuthorizations.userId, session.userId),
      ),
    )
    .orderBy(desc(autoSetupAuthorizations.createdAt))
    .limit(1);

  const gate = await evaluateAutoSetupGate(session, routerId);
  if (!gate.ok) return { superadmin: false, authorized: false, paidOffer: null, latest: latest ?? null };
  // Payé avant les offres (ou routeur remplacé) : le paiement en ligne était compris.
  const offer = (await findPaidAuthorization(routerId, session.userId))?.offer;
  return { superadmin: false, authorized: true, paidOffer: isAutoSetupOffer(offer) ? offer : "mobile_money", latest: latest ?? null };
}

export type CreateAuthorizationInput = {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  supportsContainers: boolean;
  offer: AutoSetupOffer;
  dualWan: boolean;
  /** Tarif imposé par le serveur au moment de la demande. */
  priceFcfa: number;
  amountFcfa: number;
  paymentMethod: PaymentMethodId;
  proofUrl: string | null;
};

export async function createAuthorizationRequest(
  input: CreateAuthorizationInput,
): Promise<AutoSetupAuthorizationRow> {
  const db = getDb();
  // Une seule demande manuelle en attente par routeur : la renvoyer la met à jour.
  const [again] = await db
    .update(autoSetupAuthorizations)
    .set({ ...input, proofUrl: input.proofUrl ?? undefined })
    .where(
      and(
        eq(autoSetupAuthorizations.routerId, input.routerId),
        eq(autoSetupAuthorizations.userId, input.userId),
        eq(autoSetupAuthorizations.status, "pending"),
        inArray(autoSetupAuthorizations.paymentMethod, PAYMENT_METHODS.map((m) => m.id)),
      ),
    )
    .returning();
  if (again) return again;
  const [row] = await db
    .insert(autoSetupAuthorizations)
    .values({ ...input, status: "pending" })
    .returning();
  return row;
}

export type CreatePendingAutoSetupPaymentInput = {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  supportsContainers: boolean;
  offer: AutoSetupOffer;
  dualWan: boolean;
  /** Tarif imposé par le serveur au moment de la demande. */
  priceFcfa: number;
  amountFcfa: number;
};

/**
 * Crée une demande d'auto-setup en attente de PAIEMENT EN LIGNE (GeniusPay,
 * Stripe ou Binance Pay, sans preuve). C'est la confirmation du fournisseur qui
 * l'approuvera — aucun admin ne valide.
 */
export async function createPendingAutoSetupPayment(
  input: CreatePendingAutoSetupPaymentInput,
  paymentMethod: "geniuspay" | IntlProvider = "geniuspay",
): Promise<AutoSetupAuthorizationRow> {
  const db = getDb();
  const [row] = await db
    .insert(autoSetupAuthorizations)
    .values({ ...input, paymentMethod, proofUrl: null, status: "pending" })
    .returning();
  return row;
}

/**
 * Demande approuvée : l'installation enregistrée part toute seule.
 * Import différé : le moteur d'installation dépend lui-même de ce module.
 */
export function installSoon(row: AutoSetupAuthorizationRow): void {
  if (!row.setupRequest) return;
  after(async () => {
    const { launchApprovedAutoSetup } = await import("./auto-setup-launch");
    await launchApprovedAutoSetup(row.id).catch((e) => console.error("[auto-setup] lancement", { id: row.id, error: String(e) }));
  });
}

/** Attache la référence GeniusPay à une demande (après création du checkout). */
export async function attachAutoSetupPaymentReference(
  id: string,
  paymentReference: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(autoSetupAuthorizations)
    .set({ paymentReference })
    .where(eq(autoSetupAuthorizations.id, id));
}

/**
 * Approuve la demande liée à une référence de paiement confirmée.
 * Idempotent : ne touche que les lignes "pending". Renvoie la ligne, ou null si
 * la référence est inconnue / déjà traitée.
 */
export async function approveAutoSetupPaymentByReference(
  paymentReference: string,
  provider = "GeniusPay",
): Promise<AutoSetupAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .update(autoSetupAuthorizations)
    .set({ status: "approved", decidedAt: new Date(), adminNote: `Payé en ligne (${provider})` })
    .where(
      and(
        eq(autoSetupAuthorizations.paymentReference, paymentReference),
        eq(autoSetupAuthorizations.status, "pending"),
      ),
    )
    .returning();
  if (row) installSoon(row);
  return row ?? null;
}

/** Relit les paiements Stripe / Binance encore ouverts d'une demande ou d'un routeur. */
export async function settleAutoSetupIntlPayments(where: { id: string } | { routerId: string }) {
  const db = getDb();
  const t = autoSetupAuthorizations;
  const rows = await db
    .select()
    .from(t)
    .where(
      and(
        "id" in where ? eq(t.id, where.id) : eq(t.routerId, where.routerId),
        eq(t.status, "pending"),
        inArray(t.paymentMethod, INTL_PROVIDERS.map((p) => p.id)),
      ),
    )
    .orderBy(desc(t.createdAt))
    .limit(5);
  const result = await settleIntlPayments(rows, {
    approve: approveAutoSetupPaymentByReference,
    reject: (id) =>
      db
        .update(t)
        .set({ status: "rejected", adminNote: "Paiement annulé ou expiré." })
        .where(and(eq(t.id, id), eq(t.status, "pending"))),
  });
  return { rows, result };
}

/**
 * Crée une autorisation DÉJÀ APPROUVÉE — utilisée par le paiement « depuis le
 * solde » (portefeuille XOF ou Safecoins), débité côté serveur. Pendant exact
 * de createApprovedRemoteAccessAuthorization : aucun webhook à attendre, aucun
 * admin à solliciter, l'auto-setup passe la porte au clic suivant.
 * `paymentMethod` = "wallet" | "safecoin" (colonne texte libre, comme
 * "geniuspay").
 */
export async function createApprovedAutoSetupAuthorization(input: {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  supportsContainers: boolean;
  offer: AutoSetupOffer;
  dualWan: boolean;
  /** Tarif imposé par le serveur au moment de la demande. */
  priceFcfa: number;
  amountFcfa: number;
  paymentMethod: string;
  adminNote: string;
}): Promise<AutoSetupAuthorizationRow> {
  const create = async (db: Pick<ReturnType<typeof getDb>, "insert">) => {
  const [row] = await db
    .insert(autoSetupAuthorizations)
    .values({
      orgId: input.orgId,
      userId: input.userId,
      requesterEmail: input.requesterEmail,
      requesterName: input.requesterName,
      routerId: input.routerId,
      routerName: input.routerName,
      supportsContainers: input.supportsContainers,
      offer: input.offer,
      dualWan: input.dualWan,
      priceFcfa: input.priceFcfa,
      amountFcfa: input.amountFcfa,
      paymentMethod: input.paymentMethod,
      proofUrl: null,
      status: "approved",
      decidedAt: new Date(),
      adminNote: input.adminNote,
    })
    .returning();
  return row;
  };
  if (input.paymentMethod === "wallet") return chargeWalletAtomically({
    orgId: input.orgId, type: "charge", amountCents: input.amountFcfa, status: "completed",
    note: "Configuration automatique — " + (input.routerName ?? "routeur"), createdBy: input.userId,
  }, create, input.routerId);
  return create(getDb());
}

/** Filet : rejette une autorisation (ex. si le débit du solde échoue après coup). */
export async function markAutoSetupAuthorizationRejected(
  id: string,
  note: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(autoSetupAuthorizations)
    .set({ status: "rejected", adminNote: note })
    .where(eq(autoSetupAuthorizations.id, id));
}

/** Liste toutes les demandes (dashboard superadmin), plus récentes d'abord. */
export async function listAuthorizations(): Promise<AutoSetupAuthorizationRow[]> {
  const db = getDb();
  return db
    .select()
    .from(autoSetupAuthorizations)
    .orderBy(desc(autoSetupAuthorizations.createdAt));
}

/** Valide ou refuse une demande. Idempotent sur une demande déjà décidée. */
export async function decideAuthorization(
  id: string,
  decision: "approved" | "rejected",
  decidedBy: string,
  adminNote?: string,
): Promise<AutoSetupAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .update(autoSetupAuthorizations)
    .set({
      status: decision,
      decidedAt: new Date(),
      decidedBy,
      adminNote: adminNote?.trim() || null,
    })
    .where(
      and(
        eq(autoSetupAuthorizations.id, id),
        eq(autoSetupAuthorizations.status, "pending"),
      ),
    )
    .returning();
  if (row && decision === "approved") installSoon(row);
  return row ?? null;
}
