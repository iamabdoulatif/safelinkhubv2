import { chargeWalletAtomically } from "@/lib/wallet/charge";
// TEMPORAIRE — logique métier de la porte d'autorisation des accès distants.
// Module "plain" : importable par les server actions, les server components
// (dashboard) et la garde de enablePortForward.
// TODO: Remplacer par système de paiement intégré.

import { after } from "next/server";
import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { remoteAccessAuthorizations, routerPortForwards, routers } from "@/lib/db/schema";
import { isSuperAdmin, type SessionPayload } from "@/lib/auth/session";
import { getVpnQuotaStatus } from "./vpn-quota";
import { getRouterVpnQuotaFields } from "./router-vpn-quota";
import type { PaymentMethodId } from "./auto-setup-gate-config";
import type { RemoteAccessService } from "./remote-access-gate-config";
import { cumulatedExpiry, type BillingPeriod } from "@/lib/mikrotik/billing-plans";
import { isBillingPeriod } from "./remote-access-gate-config";
import { findUsableRemoteAccessGrant } from "@/lib/remote-access/grants";
import { openForwardForRouter, withForwardLock } from "@/lib/mikrotik/open-forward";
import { supportsContainersFor } from "@/lib/mikrotik/device-catalog";
import { editionForRouter, parseEdition } from "@/lib/mikrotik/mikhmon-editions";
import { normalizeCustomSlug } from "@/lib/mikrotik/mikhmon-cloud-domain";
import { awardVpnYearlyReferral } from "@/lib/referrals/service";
import { INTL_PROVIDERS, type IntlProvider } from "./international-providers";
import { settleIntlPayments } from "./international-settlement";

export type RemoteAccessAuthorizationRow = typeof remoteAccessAuthorizations.$inferSelect;

/** Adresse MikHmon choisie avant de payer, pour ouvrir ce que le client a demandé. */
export type ActivationChoice = { mode?: "relay" | "cloud"; edition?: "v6" | "v7"; slug?: string };

/**
 * Paiement à utiliser pour une activation : celui de la durée demandée s'il
 * existe, sinon le plus récent. Exiger la durée exacte redemandait de payer à
 * qui avait réglé 12 mois, parce que l'écran revient sur « 1 mois » après le
 * paiement (HSPT-COUZA, 25/12/2026). C'est la durée PAYÉE qui est ouverte.
 */
export function pickPaidAuthorization<T extends { billingPeriod: string }>(
  rows: T[],
  requested?: BillingPeriod,
): (T & { billingPeriod: BillingPeriod }) | null {
  const valid = rows.filter((row): row is T & { billingPeriod: BillingPeriod } => isBillingPeriod(row.billingPeriod));
  return valid.find((row) => row.billingPeriod === requested) ?? valid[0] ?? null;
}

/** Paiements validés et pas encore utilisés d'un routeur : service → durée payée (UI). */
export async function listPaidPeriods(routerId: string): Promise<Record<string, BillingPeriod>> {
  const t = remoteAccessAuthorizations;
  const rows = await getDb()
    .select({ service: t.service, billingPeriod: t.billingPeriod })
    .from(t)
    .where(and(eq(t.routerId, routerId), eq(t.status, "approved"), isNull(t.consumedAt)))
    .orderBy(desc(t.decidedAt));
  const paid: Record<string, BillingPeriod> = {};
  for (const { service, billingPeriod } of rows) {
    if (!paid[service] && isBillingPeriod(billingPeriod)) paid[service] = billingPeriod;
  }
  return paid;
}

/** Autorisation utilisable : approuvée + non consommée pour ce (routeur, service). */
export async function findUsableRemoteAccessAuthorization(
  routerId: string,
  service: string,
  billingPeriod?: BillingPeriod,
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(remoteAccessAuthorizations)
    .where(
      and(
        eq(remoteAccessAuthorizations.routerId, routerId),
        eq(remoteAccessAuthorizations.service, service),
        eq(remoteAccessAuthorizations.status, "approved"),
        isNull(remoteAccessAuthorizations.consumedAt),
      ),
    )
    .orderBy(desc(remoteAccessAuthorizations.decidedAt));
  return pickPaidAuthorization(rows, billingPeriod);
}

export type RemoteAccessGateDecision =
  | { ok: true; reason: "superadmin" }
  | { ok: true; reason: "authorized"; authorizationId: string; billingPeriod: BillingPeriod }
  | { ok: true; reason: "temporary_grant"; grantId: string; expiresAt: Date }
  | { ok: true; reason: "quota"; expiresAt: Date | null }
  | { ok: false; reason: "not_authorized" };

/** Décide si `session` peut activer ce (routeur, service). Ne consomme rien. */
export async function evaluateRemoteAccessGate(
  session: SessionPayload | null,
  routerId: string,
  service: string,
  billingPeriod?: BillingPeriod,
): Promise<RemoteAccessGateDecision> {
  if (isSuperAdmin(session?.role)) return { ok: true, reason: "superadmin" };
  if (!session) return { ok: false, reason: "not_authorized" };
  const grant = await findUsableRemoteAccessGrant(session.orgId, routerId, service);
  if (grant) return { ok: true, reason: "temporary_grant", grantId: grant.id, expiresAt: grant.expiresAt };
  // Quota DE CE ROUTEUR (sa surcharge, sinon celle de l'org) : un compte à
  // plusieurs zones peut n'en avoir qu'une offerte.
  const quota = getVpnQuotaStatus(await getRouterVpnQuotaFields(routerId, session.orgId));
  if (quota.free) return { ok: true, reason: "quota", expiresAt: quota.expiresAt };
  let auth = await findUsableRemoteAccessAuthorization(routerId, service, billingPeriod);
  // Payé par Stripe ou Binance mais notification perdue : on relit chez eux.
  if (!auth && (await settleRemoteAccessIntlPayments({ routerId })).result === "paid") {
    auth = await findUsableRemoteAccessAuthorization(routerId, service, billingPeriod);
  }
  if (auth) return { ok: true, reason: "authorized", authorizationId: auth.id, billingPeriod: auth.billingPeriod };
  return { ok: false, reason: "not_authorized" };
}

/** Marque une autorisation comme consommée (après activation réussie). */
export async function consumeRemoteAccessAuthorization(authorizationId: string): Promise<void> {
  const db = getDb();
  await db
    .update(remoteAccessAuthorizations)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(remoteAccessAuthorizations.id, authorizationId),
        isNull(remoteAccessAuthorizations.consumedAt),
      ),
    );
}

/** État de la porte pour un (routeur, service) donné (UI). */
export async function getRemoteAccessGateStatus(
  session: SessionPayload | null,
  routerId: string,
  service: string,
): Promise<{
  superadmin: boolean;
  authorized: boolean;
  latest: RemoteAccessAuthorizationRow | null;
  temporaryGrant: { id: string; expiresAt: Date; reason: string } | null;
}> {
  const superadmin = isSuperAdmin(session?.role);
  if (superadmin) return { superadmin: true, authorized: true, latest: null, temporaryGrant: null };
  if (!session) return { superadmin: false, authorized: false, latest: null, temporaryGrant: null };

  const temporaryGrant = await findUsableRemoteAccessGrant(session.orgId, routerId, service);

  const db = getDb();
  const quota = getVpnQuotaStatus(await getRouterVpnQuotaFields(routerId, session.orgId));
  const [latest] = await db
    .select()
    .from(remoteAccessAuthorizations)
    .where(
      and(
        eq(remoteAccessAuthorizations.routerId, routerId),
        eq(remoteAccessAuthorizations.service, service),
      ),
    )
    .orderBy(desc(remoteAccessAuthorizations.createdAt))
    .limit(1);

  const usable = await findUsableRemoteAccessAuthorization(routerId, service);
  return {
    superadmin: false,
    authorized: Boolean(usable || temporaryGrant || quota.free),
    latest: latest ?? null,
    temporaryGrant: temporaryGrant
      ? { id: temporaryGrant.id, expiresAt: temporaryGrant.expiresAt, reason: temporaryGrant.reason }
      : null,
  };
}

export type CreateRemoteAccessAuthorizationInput = {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  service: RemoteAccessService;
  billingPeriod: BillingPeriod;
  activation?: ActivationChoice;
  amountFcfa: number;
  paymentMethod: PaymentMethodId;
  proofUrl: string | null;
};

export async function createRemoteAccessAuthorizationRequest(
  input: CreateRemoteAccessAuthorizationInput,
): Promise<RemoteAccessAuthorizationRow> {
  const db = getDb();
  const [row] = await db
    .insert(remoteAccessAuthorizations)
    .values({ ...input, status: "pending" })
    .returning();
  return row;
}

export type CreatePendingRemoteAccessPaymentInput = {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  service: RemoteAccessService;
  billingPeriod: BillingPeriod;
  activation?: ActivationChoice;
  amountFcfa: number;
};

/**
 * Crée une demande d'accès distant en attente de PAIEMENT EN LIGNE (GeniusPay,
 * Stripe ou Binance Pay, sans preuve). Contrairement au flux manuel, aucun admin
 * ne valide : c'est la confirmation du fournisseur qui l'approuve. Renvoie la
 * ligne pour qu'on y attache ensuite la référence de la transaction.
 */
export async function createPendingRemoteAccessPayment(
  input: CreatePendingRemoteAccessPaymentInput,
  paymentMethod: "geniuspay" | IntlProvider = "geniuspay",
): Promise<RemoteAccessAuthorizationRow> {
  const db = getDb();
  const [row] = await db
    .insert(remoteAccessAuthorizations)
    .values({ ...input, paymentMethod, proofUrl: null, status: "pending" })
    .returning();
  return row;
}

/** Attache la référence GeniusPay à une demande (après création du checkout). */
export async function attachRemoteAccessPaymentReference(
  id: string,
  paymentReference: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(remoteAccessAuthorizations)
    .set({ paymentReference })
    .where(eq(remoteAccessAuthorizations.id, id));
}

/**
 * Approuve la demande liée à une référence de paiement confirmée.
 * Idempotent : ne touche que les lignes encore "pending", donc rejouer le
 * webhook (ou le retester) ne change rien. Renvoie la ligne approuvée, ou null
 * si la référence est inconnue / déjà traitée.
 */
export async function approveRemoteAccessPaymentByReference(
  paymentReference: string,
  provider = "GeniusPay",
): Promise<RemoteAccessAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .update(remoteAccessAuthorizations)
    .set({ status: "approved", decidedAt: new Date(), adminNote: `Payé en ligne (${provider})` })
    .where(
      and(
        eq(remoteAccessAuthorizations.paymentReference, paymentReference),
        eq(remoteAccessAuthorizations.status, "pending"),
      ),
    )
    .returning();
  // Parrainage : un accès distant D'UN AN qui vient d'être payé rapporte au
  // parrain du filleul. Placé ici (et non chez l'appelant) pour couvrir le
  // webhook quel que soit son point d'entrée. Le `pending`-only ci-dessus rend
  // l'appel idempotent, awardReferral l'est aussi.
  if (row) await awardVpnYearlyReferral(row.orgId, row.billingPeriod);
  if (row) activateSoon(row.id);
  return row ?? null;
}

/** Relit les paiements Stripe / Binance encore ouverts d'une demande ou d'un routeur. */
export async function settleRemoteAccessIntlPayments(where: { id: string } | { routerId: string }) {
  const db = getDb();
  const t = remoteAccessAuthorizations;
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
    approve: approveRemoteAccessPaymentByReference,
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
 * solde » (portefeuille XOF ou Safecoins), débité côté serveur. `paymentMethod`
 * = "wallet" | "safecoin" (colonne texte libre, comme "geniuspay").
 */
export async function createApprovedRemoteAccessAuthorization(input: {
  orgId: string;
  userId: string;
  requesterEmail: string;
  requesterName: string;
  routerId: string;
  routerName: string | null;
  service: RemoteAccessService;
  billingPeriod: BillingPeriod;
  activation?: ActivationChoice;
  amountFcfa: number;
  paymentMethod: string;
  adminNote: string;
}): Promise<RemoteAccessAuthorizationRow> {
  const create = async (db: Pick<ReturnType<typeof getDb>, "insert">) => {
  const [row] = await db
    .insert(remoteAccessAuthorizations)
    .values({
      orgId: input.orgId,
      userId: input.userId,
      requesterEmail: input.requesterEmail,
      requesterName: input.requesterName,
      routerId: input.routerId,
      routerName: input.routerName,
      service: input.service,
      billingPeriod: input.billingPeriod,
      activation: input.activation,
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
    note: "Accès distant — " + (input.routerName ?? "routeur"), createdBy: input.userId,
  }, create, input.routerId);
  return create(getDb());
}

/** Filet : rejette une autorisation (ex. si le débit du solde échoue après coup). */
export async function markRemoteAccessAuthorizationRejected(id: string, note: string): Promise<void> {
  const db = getDb();
  await db
    .update(remoteAccessAuthorizations)
    .set({ status: "rejected", adminNote: note })
    .where(eq(remoteAccessAuthorizations.id, id));
}

export async function listRemoteAccessAuthorizations(): Promise<RemoteAccessAuthorizationRow[]> {
  const db = getDb();
  return db
    .select()
    .from(remoteAccessAuthorizations)
    .orderBy(desc(remoteAccessAuthorizations.createdAt));
}

export async function decideRemoteAccessAuthorization(
  id: string,
  decision: "approved" | "rejected",
  decidedBy: string,
  adminNote?: string,
): Promise<RemoteAccessAuthorizationRow | null> {
  const db = getDb();
  const [row] = await db
    .update(remoteAccessAuthorizations)
    .set({
      status: decision,
      decidedAt: new Date(),
      decidedBy,
      adminNote: adminNote?.trim() || null,
    })
    .where(
      and(
        eq(remoteAccessAuthorizations.id, id),
        eq(remoteAccessAuthorizations.status, "pending"),
      ),
    )
    .returning();
  // Même prime que par le webhook quand l'admin valide une preuve manuelle.
  if (row && decision === "approved") {
    await awardVpnYearlyReferral(row.orgId, row.billingPeriod);
    activateSoon(row.id);
  }
  return row ?? null;
}

/**
 * Achat CUMULABLE : un paiement approuvé alors que l'accès est déjà ouvert le
 * prolonge tout de suite — même port, même adresse — au lieu d'attendre un
 * clic d'activation qui n'existe pas pour un accès déjà public. Les jours
 * restants sont gardés (5 jours + 1 mois ≈ 35 jours). Consomme l'autorisation
 * dans la même transaction : un paiement = une prolongation. Sans accès ouvert
 * (ou accès illimité), rien ne change : l'autorisation sert à l'activation.
 */
export async function extendActiveRemoteAccess(row: RemoteAccessAuthorizationRow): Promise<boolean> {
  const { routerId, billingPeriod: period } = row;
  if (row.status !== "approved" || row.consumedAt || !routerId || !isBillingPeriod(period)) return false;
  return getDb().transaction(async (tx) => {
    const forwards = await tx
      .select({ id: routerPortForwards.id, expiresAt: routerPortForwards.expiresAt })
      .from(routerPortForwards)
      .where(
        and(
          eq(routerPortForwards.routerId, routerId),
          eq(routerPortForwards.service, row.service),
          eq(routerPortForwards.status, "active"),
          isNotNull(routerPortForwards.expiresAt),
        ),
      )
      .for("update");
    if (forwards.length === 0) return false;
    const [used] = await tx
      .update(remoteAccessAuthorizations)
      .set({ consumedAt: new Date() })
      .where(and(eq(remoteAccessAuthorizations.id, row.id), isNull(remoteAccessAuthorizations.consumedAt)))
      .returning({ id: remoteAccessAuthorizations.id });
    if (!used) return false;
    for (const forward of forwards) {
      await tx
        .update(routerPortForwards)
        .set({ expiresAt: cumulatedExpiry(forward.expiresAt, period), billingPeriod: period, expiryNotifiedAt: null })
        .where(eq(routerPortForwards.id, forward.id));
    }
    return true;
  });
}

export type PaidActivation = "extended" | "opened" | "waiting" | "none";

/**
 * Un paiement validé ouvre son accès TOUT SEUL : prolongation s'il est déjà
 * ouvert, ouverture sinon. L'autorisation n'est consommée qu'une fois l'accès
 * créé ; « waiting » (routeur hors ligne, relais muet) est repris par le cron.
 */
export async function activatePaidRemoteAccess(id: string): Promise<PaidActivation> {
  const db = getDb();
  const t = remoteAccessAuthorizations;
  const read = async () => (await db.select().from(t).where(eq(t.id, id)).limit(1))[0];
  const first = await read();
  if (!first?.routerId) return "none";
  const { routerId, service } = first;

  return withForwardLock(routerId, service, async () => {
    const auth = await read();
    if (!auth || auth.status !== "approved" || auth.consumedAt || !isBillingPeriod(auth.billingPeriod)) return "none";
    if (await extendActiveRemoteAccess(auth)) return "extended";

    const [open] = await db
      .select({ id: routerPortForwards.id })
      .from(routerPortForwards)
      .where(and(
        eq(routerPortForwards.routerId, routerId),
        eq(routerPortForwards.service, service),
        eq(routerPortForwards.status, "active"),
      ))
      .limit(1);
    if (open) return "none"; // accès sans date de fin : rien à prolonger

    const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
    // La durée ne démarre pas sur un routeur injoignable.
    if (!router || router.status !== "online") return "waiting";

    // Les jours gratuits restants s'ajoutent à la durée payée.
    const quota = getVpnQuotaStatus(await getRouterVpnQuotaFields(routerId, router.orgId));
    const containers = supportsContainersFor(router.supportsContainers, router.model);
    const choice = (auth.activation ?? {}) as ActivationChoice;
    const slug = choice.slug ? normalizeCustomSlug(choice.slug) : null;
    const result = await openForwardForRouter(
      routerId,
      service,
      auth.billingPeriod,
      false,
      cumulatedExpiry(quota.free ? quota.expiresAt : null, auth.billingPeriod),
      null,
      choice.edition ? parseEdition(choice.edition) : editionForRouter(containers)?.id ?? "v7",
      slug?.ok ? slug.slug : undefined,
      // Même défaut que l'écran : conteneur du routeur s'il en a un, sinon hébergé.
      containers === false ? "cloud" : choice.mode ?? (containers ? "relay" : "cloud"),
    );
    if (!result.success) {
      console.warn("[acces-distant] ouverture automatique à reprendre", { id, service, error: result.error });
      return "waiting";
    }
    await consumeRemoteAccessAuthorization(id);
    return "opened";
  });
}

/** Après la réponse : ouvrir prend plusieurs secondes, le webhook n'attend pas. */
function activateSoon(id: string): void {
  const run = () => activatePaidRemoteAccess(id).catch((e) => console.error("[acces-distant] ouverture automatique", { id, error: String(e) }));
  after(run);
}

/**
 * Rattrapage (cron, toutes les 2 min) : paiements validés dont l'accès n'est pas
 * encore ouvert ou prolongé.
 * ponytail: 3 ouvertures par passage ; des échecs répétés passent après les
 * paiements récents, une vraie file si le volume l'exige.
 */
export async function activatePendingPaidAccesses(limit = 3) {
  const t = remoteAccessAuthorizations;
  const rows = await getDb()
    .select({ id: t.id })
    .from(t)
    .innerJoin(routers, eq(routers.id, t.routerId))
    .leftJoin(routerPortForwards, and(
      eq(routerPortForwards.routerId, t.routerId),
      eq(routerPortForwards.service, t.service),
      eq(routerPortForwards.status, "active"),
    ))
    .where(and(
      eq(t.status, "approved"),
      isNull(t.consumedAt),
      or(
        isNotNull(routerPortForwards.expiresAt),
        and(isNull(routerPortForwards.id), eq(routers.status, "online")),
      ),
    ))
    .orderBy(desc(t.decidedAt))
    .limit(limit);
  const done: PaidActivation[] = [];
  for (const { id } of rows) done.push(await activatePaidRemoteAccess(id).catch(() => "waiting" as const));
  return done;
}
