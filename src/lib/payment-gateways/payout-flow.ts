// Flux de retrait des gains — partie serveur commune aux actions (demande,
// annulation, approbation) et au cron d'exécution :
//
//   demande ─ MFA + KYC + score → awaiting_approval ─ superadmin (TOUS) → scheduled
//   scheduled ─ réserve (1 h ou 24 h selon le score, release_at, annulable) ─ cron → submitting → fournisseur
//   (GeniusPay, PawaPay, SasPay, Paystack ou FeexPay — payout-providers.ts)
//   → pending | processing ─ cron (relecture) → succeeded | failed | …
//   réponse perdue → unknown ─ cron (recherche par référence) ou superadmin → succeeded | failed
//
// Chaque transition écrit une ligne dans payout_events et, quand quelqu'un
// doit le savoir, envoie un e-mail. Les transitions passent par des UPDATE
// conditionnés au statut courant : deux exécutions concurrentes (cron qui se
// chevauche, double clic d'approbation) ne peuvent pas sortir l'argent deux fois.

import { and, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { creditWalletFromPayout, revokeWalletFromPayout } from "@/lib/wallet/topup-confirmation";
import { orgPayouts, payoutEvents, users } from "@/lib/db/schema";
import { sendNoticeEmail } from "@/lib/auth/email";
import { sendAlertExtras } from "@/lib/notifications/notification-delivery";
import { FINAL_PAYOUT_STATUSES } from "./geniuspay-payout";
import { findPayoutDestination, formatPayoutAmount, normalizePayoutPhone, parseTopupTarget, PAYOUT_PROVIDER_LABELS, type PayoutProviderId } from "./payout-catalog";
import { getOrgFees } from "./fees";
import { maxPayout } from "./payout-view";
import { findLostPayout, getOrgPayoutCreds, readPayout, sendPayout } from "./payout-providers";

const PAGE = "/admin/float#retrait";
const money = (p: { amountFcfa: number; currency: string }) => formatPayoutAmount(p.amountFcfa, p.currency);
const providerName = (p: { provider: string }) => PAYOUT_PROVIDER_LABELS[p.provider as PayoutProviderId] ?? p.provider;
const when = (d: Date) => d.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Abidjan" });

type Payout = typeof orgPayouts.$inferSelect;

export async function logPayoutEvent(
  p: { id: string; orgId: string },
  event: string,
  actorUserId: string | null,
  detail?: Record<string, unknown>,
): Promise<void> {
  await getDb().insert(payoutEvents).values({ payoutId: p.id, orgId: p.orgId, actorUserId, event, detail: detail ?? null });
}

async function orgAdminEmails(orgId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.orgId, orgId), inArray(users.role, ["admin", "superadmin"])));
  return rows.map((r) => r.email);
}

async function superadminEmails(): Promise<string[]> {
  const rows = await getDb().select({ email: users.email }).from(users).where(eq(users.role, "superadmin"));
  return rows.map((r) => r.email);
}

/** Best-effort : un e-mail raté ne doit jamais bloquer un retrait. */
async function mail(to: string[], subject: string, title: string, lines: string[], cta: string, path: string) {
  if (!to.length) return;
  try {
    await sendNoticeEmail(to, subject, title, lines, cta, path);
  } catch (e) {
    console.warn("[payout] e-mail non envoyé", String(e));
  }
}

/** E-mail aux admins de l'org (toujours : il protège les gains) + SMS/WhatsApp selon Paramètres → Notifications. */
async function orgMail(orgId: string, subject: string, title: string, lines: string[], cta: string, path: string) {
  await Promise.all([
    mail(await orgAdminEmails(orgId), subject, title, lines, cta, path),
    sendAlertExtras(orgId, "payouts", `SafeLinkHub — ${subject}.`),
  ]);
}

export async function notifyScheduled(p: Payout): Promise<void> {
  await orgMail(p.orgId,
    `retrait de ${money(p)} programmé`,
    "Retrait programmé",
    [
      `Un retrait de ${money(p)} vers ${p.phone} a été demandé sur votre compte SafeLinkHub.`,
      ...(p.commissionFcfa ? [`Commission SafeLinkHub : ${formatPayoutAmount(p.commissionFcfa, p.currency)}, prélevée en plus une fois le retrait versé.`] : []),
      `Il sera exécuté à partir du ${when(p.releaseAt!)}. Jusque-là, vous pouvez l'annuler.`,
      "Si vous n'êtes pas à l'origine de cette demande, annulez-la tout de suite et changez votre mot de passe.",
    ],
    "Voir ou annuler",
    PAGE,
  );
}

export async function notifyAwaitingApproval(p: Payout): Promise<void> {
  await Promise.all([
    orgMail(p.orgId,
      `retrait de ${money(p)} en vérification`,
      "Retrait en cours de vérification",
      [
        `Votre demande de retrait de ${money(p)} vers ${p.phone} doit être validée par notre équipe avant d'être programmée.`,
        "Vous recevrez un e-mail dès qu'elle sera traitée. Vous pouvez l'annuler en attendant.",
      ],
      "Voir mes retraits",
      PAGE,
    ),
    mail(
      await superadminEmails(),
      `retrait à approuver (${money(p)}, score ${p.riskScore})`,
      "Retrait à approuver",
      [`${money(p)} vers ${p.phone}. Score ${p.riskScore}/100.`, ...(p.riskReasons ?? []).map((r) => `• ${r}`)],
      "Ouvrir la file",
      "/admin/payouts",
    ),
  ]);
}

/** Statut final atteint : crédite (ou reprend) une recharge, puis prévient l'org. */
export async function finalizePayout(p: Payout): Promise<void> {
  if (p.purpose === "commission") return; // affichée au superadmin, l'org n'attend rien
  if (p.purpose === "wallet_topup") {
    if (p.status === "succeeded") await creditWalletFromPayout(p);
    if (p.status === "reversed") await revokeWalletFromPayout(p.id);
  }
  await notifyFinal(p);
}

/** Réponse perdue : l'argent est PEUT-ÊTRE parti. Surtout ne pas écrire « non versé ». */
async function notifyUnknown(p: Payout): Promise<void> {
  await Promise.all([
    p.purpose !== "commission" && orgMail(p.orgId,
      `retrait de ${money(p)} en cours de vérification`,
      "Retrait en cours de vérification",
      [
        `${providerName(p)} n'a pas confirmé votre retrait de ${money(p)} vers ${p.phone}. Il a peut-être été versé.`,
        "Nous vérifions auprès du fournisseur. Vous serez prévenu dès que ce sera tranché ; aucun autre retrait n'est possible d'ici là.",
      ],
      "Voir mes retraits",
      PAGE,
    ),
    mail(
      await superadminEmails(),
      `retrait à vérifier (${money(p)})`,
      "Retrait à vérifier chez le fournisseur",
      [`${money(p)} vers ${p.phone} via ${providerName(p)}. Référence : ${p.id}.`, ...(p.failureReason ? [`Motif : ${p.failureReason}`] : [])],
      "Trancher",
      "/admin/payouts",
    ),
  ]);
}

async function notifyFinal(p: Payout): Promise<void> {
  const ok = p.status === "succeeded";
  const to = p.purpose === "wallet_topup" ? "votre portefeuille SafeLinkHub" : p.phone;
  await orgMail(p.orgId,
    ok ? `retrait de ${money(p)} versé` : `retrait de ${money(p)} non versé`,
    ok ? "Retrait versé" : "Retrait non versé",
    ok
      ? [p.purpose === "wallet_topup" ? `${money(p)} ont été crédités sur votre portefeuille SafeLinkHub.` : `${money(p)} ont été envoyés vers ${p.phone}.`]
      : [
          `Le retrait de ${money(p)} vers ${to} n'a pas abouti (${p.status}).`,
          ...(p.failureReason ? [`Motif : ${p.failureReason}`] : []),
          `En cas d'échec chez l'opérateur, ${providerName(p)} recrédite normalement le montant sur votre solde.`,
        ],
    "Voir mes retraits",
    PAGE,
  );
}

export async function notifyRejected(p: Payout, reason: string): Promise<void> {
  await orgMail(p.orgId,
    `retrait de ${money(p)} refusé`,
    "Retrait refusé",
    [`Votre demande de retrait de ${money(p)} vers ${p.phone} a été refusée.`, `Motif : ${reason}`, "Rien n'a été débité."],
    "Voir mes retraits",
    PAGE,
  );
}

/** Met à jour un retrait d'après le fournisseur ; journalise et notifie s'il devient final. */
async function applyProviderState(p: Payout, next: { id: string; status: string; fee: number | null; failureReason: string | null }) {
  if (next.status === p.status) return;
  const final = FINAL_PAYOUT_STATUSES.has(next.status);
  const [updated] = await getDb()
    .update(orgPayouts)
    .set({
      status: next.status,
      providerPayoutId: p.providerPayoutId ?? next.id,
      feeFcfa: next.fee ?? p.feeFcfa,
      failureReason: next.failureReason,
      updatedAt: new Date(),
      ...(final ? { completedAt: new Date() } : {}),
    })
    .where(and(eq(orgPayouts.id, p.id), eq(orgPayouts.status, p.status)))
    .returning();
  if (!updated) return; // un autre passage l'a déjà fait avancer
  await logPayoutEvent(p, `provider_${next.status}`, null, { failureReason: next.failureReason, fee: next.fee });
  if (final) await finalizePayout(updated);
}

/** Exécute UN retrait dont la réserve est échue (déjà réclamé en « submitting »). */
async function executeClaimed(p: Payout): Promise<void> {
  const key = await getOrgPayoutCreds(p.orgId, p.provider);
  const dest = findPayoutDestination(p.provider, p.countryCode, p.operator);
  if (!key || !dest) {
    const reason = !key ? `Clé ${providerName(p)} absente ou passerelle désactivée.` : "Destination de retrait inconnue.";
    await getDb().update(orgPayouts).set({ status: "failed", failureReason: reason, updatedAt: new Date(), completedAt: new Date() }).where(eq(orgPayouts.id, p.id));
    await logPayoutEvent(p, "execution_failed", null, { error: !key ? "no_payout_key" : "unknown_destination" });
    await finalizePayout({ ...p, status: "failed", failureReason: reason });
    return;
  }
  await logPayoutEvent(p, "executing", null, { provider: p.provider });
  const res = await sendPayout(p.provider, key, {
    reference: p.id,
    amount: p.amountFcfa,
    country: dest.country,
    method: dest.method,
    phone: p.phone,
    name: p.beneficiaryName ?? undefined,
  });
  if (res.ok) {
    const final = FINAL_PAYOUT_STATUSES.has(res.payout.status);
    const [updated] = await getDb()
      .update(orgPayouts)
      .set({
        status: res.payout.status,
        providerPayoutId: res.payout.id,
        feeFcfa: res.payout.fee,
        failureReason: res.payout.failureReason,
        updatedAt: new Date(),
        ...(final ? { completedAt: new Date() } : {}),
      })
      .where(eq(orgPayouts.id, p.id))
      .returning();
    await logPayoutEvent(p, "submitted", null, { providerPayoutId: res.payout.id, status: res.payout.status, fee: res.payout.fee });
    if (final) await finalizePayout(updated);
    return;
  }
  // Erreur nette : rien n'est parti. Réponse perdue : « unknown », à vérifier
  // chez le fournisseur — on ne relance PAS (le retrait a peut-être été pris).
  const status = res.ambiguous ? "unknown" : "failed";
  const [updated] = await getDb()
    .update(orgPayouts)
    .set({ status, failureReason: res.error, updatedAt: new Date(), ...(status === "failed" ? { completedAt: new Date() } : {}) })
    .where(eq(orgPayouts.id, p.id))
    .returning();
  await logPayoutEvent(p, status === "unknown" ? "execution_unknown" : "execution_failed", null, { error: res.error });
  await (status === "unknown" ? notifyUnknown(updated) : finalizePayout(updated));
}

/**
 * Commission des retraits VERSÉS : une seconde ligne, du même solde vers le
 * numéro de réception de la plateforme, qui suit ensuite le même chemin qu'un
 * retrait. `parent_id` unique : jamais prélevée deux fois. Les frais de ce
 * transfert sont pris sur la commission, l'organisateur ne paie que le taux annoncé.
 * ponytail: un échec (solde vidé entre-temps) reste « non perçu », sans nouvel essai.
 */
async function queueCommissions(limit: number): Promise<void> {
  const target = parseTopupTarget(process.env.WALLET_TOPUP_PAYOUT_TO);
  if (!target) return;
  const db = getDb();
  const due = await db
    .select()
    .from(orgPayouts)
    .where(
      and(
        eq(orgPayouts.status, "succeeded"),
        eq(orgPayouts.purpose, "withdrawal"),
        gt(orgPayouts.commissionFcfa, 0),
        gte(orgPayouts.completedAt, sql`now() - interval '7 days'`),
        sql`not exists (select 1 from org_payouts c where c.parent_id = ${orgPayouts.id})`,
      ),
    )
    .limit(limit);
  await each(due, async (p) => {
    const dest = findPayoutDestination(p.provider, target.iso2, target.methodId);
    const phone = dest && normalizePayoutPhone(target.phone, dest.country);
    if (!dest || !phone) return;
    const rates = (await getOrgFees(p.orgId))
      .find((f) => f.provider === p.provider)
      ?.countries.find((c) => c.iso2 === target.iso2)
      ?.rows.find((r) => r.method === dest.method.label)?.payout;
    const amountFcfa = maxPayout(p.commissionFcfa, rates);
    if (amountFcfa < 1) return;
    const [row] = await db
      .insert(orgPayouts)
      .values({
        orgId: p.orgId,
        parentId: p.id,
        purpose: "commission",
        amountFcfa,
        currency: dest.country.currency,
        provider: p.provider,
        countryCode: target.iso2,
        operator: target.methodId,
        phone,
        beneficiaryName: "SafeLinkHub",
        status: "scheduled",
        releaseAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (row) await logPayoutEvent(row, "commission_queued", null, { parentId: p.id, commission: p.commissionFcfa, sent: amountFcfa });
  });
}

/** Un retrait en erreur ne doit pas priver les suivants de leur passage. */
async function each(rows: Payout[], run: (p: Payout) => Promise<void>): Promise<void> {
  for (const p of rows) {
    try {
      await run(p);
    } catch (e) {
      console.error("[payout] passage en erreur", { payoutId: p.id, error: String(e) });
    }
  }
}

/**
 * Passe du cron (/api/cron/payouts) : exécute les retraits dont la réserve est
 * échue, puis rafraîchit ceux en cours chez leur fournisseur. Idempotent.
 */
export async function runPayoutCron(limit = 20): Promise<{ executed: number; refreshed: number }> {
  const db = getDb();
  await queueCommissions(limit).catch((e) => console.error("[payout] commissions en erreur", String(e)));
  // Réclamation atomique : seul le passage qui fait basculer la ligne de
  // « scheduled » à « submitting » l'exécute.
  const claimed = await db
    .update(orgPayouts)
    .set({ status: "submitting", updatedAt: new Date() })
    .where(
      and(
        eq(orgPayouts.status, "scheduled"),
        lte(orgPayouts.releaseAt, new Date()),
        sql`${orgPayouts.id} in (select id from org_payouts where status = 'scheduled' and release_at <= now() order by release_at limit ${limit})`,
      ),
    )
    .returning();
  await each(claimed, executeClaimed);

  // Ligne restée « submitting » (processus tué entre la réclamation et la
  // réponse du fournisseur) : on ne sait pas si l'argent est parti → « unknown »,
  // à vérifier à la main. Jamais de nouvelle tentative automatique.
  const stuck = await db
    .update(orgPayouts)
    .set({ status: "unknown", failureReason: "Exécution interrompue : vérifiez chez le fournisseur.", updatedAt: new Date() })
    .where(and(eq(orgPayouts.status, "submitting"), sql`${orgPayouts.updatedAt} < now() - interval '10 minutes'`))
    .returning();
  await each(stuck, async (p) => {
    await logPayoutEvent(p, "execution_unknown", null, { error: "stuck_submitting" });
    await notifyUnknown(p);
  });

  // Ordre tiré au sort : au-delà de `limit` retraits ouverts, aucun n'est oublié.
  const open = await db
    .select()
    .from(orgPayouts)
    .where(inArray(orgPayouts.status, ["pending", "processing", "unknown"]))
    .orderBy(sql`random()`)
    .limit(limit);
  // Une recharge versée peut encore être annulée chez GeniusPay pendant 72 h par
  // l'organisation elle-même : la suivre jusque-là, sinon elle garderait le
  // crédit ET l'argent. `completedAt` de plus de 5 min : laisse finir le passage
  // qui vient de la conclure (et rattrape son crédit s'il a été interrompu).
  const topups = await db
    .select()
    .from(orgPayouts)
    .where(
      and(
        inArray(orgPayouts.purpose, ["wallet_topup", "commission"]),
        eq(orgPayouts.status, "succeeded"),
        gte(orgPayouts.completedAt, sql`now() - interval '73 hours'`),
        lte(orgPayouts.completedAt, sql`now() - interval '5 minutes'`),
      ),
    )
    .orderBy(sql`random()`)
    .limit(limit);
  let refreshed = 0;
  const keys = new Map<string, string | null>();
  const refresh = async (p: Payout) => {
    const k = `${p.orgId}:${p.provider}`;
    if (!keys.has(k)) keys.set(k, await getOrgPayoutCreds(p.orgId, p.provider));
    const key = keys.get(k);
    if (!key) return;
    if (!p.providerPayoutId) {
      const found = await findLostPayout(p.provider, key, p.id);
      if (!found) return;
      await applyProviderState(p, found);
    } else {
      const res = await readPayout(p.provider, key, p.providerPayoutId);
      if (!res.ok) return;
      // Déjà versé : seule une reprise des fonds compte encore.
      if (p.status === "succeeded" && res.payout.status !== "reversed") return;
      await applyProviderState(p, res.payout);
    }
    refreshed++;
  };
  await each(open, refresh);
  await each(topups, async (p) => {
    if (p.purpose === "wallet_topup") await creditWalletFromPayout(p); // sans effet si déjà crédité
    await refresh(p);
  });
  return { executed: claimed.length, refreshed };
}
