// Flux de retrait des gains — partie serveur commune aux actions (demande,
// annulation, approbation) et au cron d'exécution :
//
//   demande ─ MFA + KYC + score ─┬─ score élevé → awaiting_approval ─ superadmin ─┐
//                                └──────────────────────────────────────────────┴→ scheduled
//   scheduled ─ réserve (release_at, annulable) ─ cron → submitting → POST /v2/payouts
//   → pending | processing ─ cron (GET /v2/payouts/{id}) → succeeded | failed | …
//
// Chaque transition écrit une ligne dans payout_events et, quand quelqu'un
// doit le savoir, envoie un e-mail. Les transitions passent par des UPDATE
// conditionnés au statut courant : deux exécutions concurrentes (cron qui se
// chevauche, double clic d'approbation) ne peuvent pas sortir l'argent deux fois.

import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { orgPayouts, payoutEvents, users } from "@/lib/db/schema";
import { sendPayoutEmail } from "@/lib/auth/email";
import { createPayout, FINAL_PAYOUT_STATUSES, getOrgPayoutKey, getPayout, type PayoutOperator } from "./geniuspay-payout";

const PAGE = "/admin/settings/payment-gateways";
const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;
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
    await sendPayoutEmail(to, subject, title, lines, cta, path);
  } catch (e) {
    console.warn("[payout] e-mail non envoyé", String(e));
  }
}

export async function notifyScheduled(p: Payout): Promise<void> {
  await mail(
    await orgAdminEmails(p.orgId),
    `retrait de ${fcfa(p.amountFcfa)} programmé`,
    "Retrait programmé",
    [
      `Un retrait de ${fcfa(p.amountFcfa)} vers ${p.phone} a été demandé sur votre compte SafeLinkHub.`,
      `Il sera exécuté à partir du ${when(p.releaseAt!)}. Jusque-là, vous pouvez l'annuler.`,
      "Si vous n'êtes pas à l'origine de cette demande, annulez-la tout de suite et changez votre mot de passe.",
    ],
    "Voir ou annuler",
    PAGE,
  );
}

export async function notifyAwaitingApproval(p: Payout): Promise<void> {
  await Promise.all([
    mail(
      await orgAdminEmails(p.orgId),
      `retrait de ${fcfa(p.amountFcfa)} en vérification`,
      "Retrait en cours de vérification",
      [
        `Votre demande de retrait de ${fcfa(p.amountFcfa)} vers ${p.phone} doit être validée par notre équipe avant d'être programmée.`,
        "Vous recevrez un e-mail dès qu'elle sera traitée. Vous pouvez l'annuler en attendant.",
      ],
      "Voir mes retraits",
      PAGE,
    ),
    mail(
      await superadminEmails(),
      `retrait à approuver (${fcfa(p.amountFcfa)}, score ${p.riskScore})`,
      "Retrait à approuver",
      [`${fcfa(p.amountFcfa)} vers ${p.phone}. Score ${p.riskScore}/100.`, ...(p.riskReasons ?? []).map((r) => `• ${r}`)],
      "Ouvrir la file",
      "/admin/payouts",
    ),
  ]);
}

async function notifyFinal(p: Payout): Promise<void> {
  const ok = p.status === "succeeded";
  await mail(
    await orgAdminEmails(p.orgId),
    ok ? `retrait de ${fcfa(p.amountFcfa)} versé` : `retrait de ${fcfa(p.amountFcfa)} non versé`,
    ok ? "Retrait versé" : "Retrait non versé",
    ok
      ? [`${fcfa(p.amountFcfa)} ont été envoyés vers ${p.phone}.`]
      : [
          `Le retrait de ${fcfa(p.amountFcfa)} vers ${p.phone} n'a pas abouti (${p.status}).`,
          ...(p.failureReason ? [`Motif : ${p.failureReason}`] : []),
          "En cas d'échec chez l'opérateur, GeniusPay recrédite le montant sur votre wallet payout.",
        ],
    "Voir mes retraits",
    PAGE,
  );
}

export async function notifyRejected(p: Payout, reason: string): Promise<void> {
  await mail(
    await orgAdminEmails(p.orgId),
    `retrait de ${fcfa(p.amountFcfa)} refusé`,
    "Retrait refusé",
    [`Votre demande de retrait de ${fcfa(p.amountFcfa)} vers ${p.phone} a été refusée.`, `Motif : ${reason}`, "Rien n'a été débité."],
    "Voir mes retraits",
    PAGE,
  );
}

/** Met à jour un retrait chez GeniusPay ; journalise et notifie s'il devient final. */
async function applyProviderState(p: Payout, next: { status: string; fee: number | null; failureReason: string | null }) {
  if (next.status === p.status) return;
  const final = FINAL_PAYOUT_STATUSES.has(next.status);
  const [updated] = await getDb()
    .update(orgPayouts)
    .set({
      status: next.status,
      feeFcfa: next.fee ?? p.feeFcfa,
      failureReason: next.failureReason,
      updatedAt: new Date(),
      ...(final ? { completedAt: new Date() } : {}),
    })
    .where(and(eq(orgPayouts.id, p.id), eq(orgPayouts.status, p.status)))
    .returning();
  if (!updated) return; // un autre passage l'a déjà fait avancer
  await logPayoutEvent(p, `provider_${next.status}`, null, { failureReason: next.failureReason, fee: next.fee });
  if (final) await notifyFinal(updated);
}

/** Exécute UN retrait dont la réserve est échue (déjà réclamé en « submitting »). */
async function executeClaimed(p: Payout): Promise<void> {
  const key = await getOrgPayoutKey(p.orgId);
  if (!key) {
    await getDb().update(orgPayouts).set({ status: "failed", failureReason: "Clé payout absente ou GeniusPay désactivé.", updatedAt: new Date(), completedAt: new Date() }).where(eq(orgPayouts.id, p.id));
    await logPayoutEvent(p, "execution_failed", null, { error: "no_payout_key" });
    await notifyFinal({ ...p, status: "failed", failureReason: "Clé payout absente ou GeniusPay désactivé." });
    return;
  }
  await logPayoutEvent(p, "executing", null);
  const res = await createPayout(key, {
    reference: p.id,
    amountFcfa: p.amountFcfa,
    phone: p.phone,
    operator: p.operator as PayoutOperator,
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
    if (final) await notifyFinal(updated);
    return;
  }
  // Erreur nette : rien n'est parti. Réponse perdue : « unknown », à vérifier
  // dans GeniusPay — on ne relance PAS (le retrait a peut-être été pris).
  const status = res.ambiguous ? "unknown" : "failed";
  const [updated] = await getDb()
    .update(orgPayouts)
    .set({ status, failureReason: res.error, updatedAt: new Date(), ...(status === "failed" ? { completedAt: new Date() } : {}) })
    .where(eq(orgPayouts.id, p.id))
    .returning();
  await logPayoutEvent(p, status === "unknown" ? "execution_unknown" : "execution_failed", null, { error: res.error });
  await notifyFinal(updated);
}

/**
 * Passe du cron (/api/cron/payouts) : exécute les retraits dont la réserve est
 * échue, puis rafraîchit ceux en cours chez GeniusPay. Idempotent.
 */
export async function runPayoutCron(limit = 20): Promise<{ executed: number; refreshed: number }> {
  const db = getDb();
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
  for (const p of claimed) await executeClaimed(p);

  // Ligne restée « submitting » (processus tué entre la réclamation et la
  // réponse de GeniusPay) : on ne sait pas si l'argent est parti → « unknown »,
  // à vérifier à la main. Jamais de nouvelle tentative automatique.
  const stuck = await db
    .update(orgPayouts)
    .set({ status: "unknown", failureReason: "Exécution interrompue : vérifiez dans GeniusPay.", updatedAt: new Date() })
    .where(and(eq(orgPayouts.status, "submitting"), sql`${orgPayouts.updatedAt} < now() - interval '10 minutes'`))
    .returning();
  for (const p of stuck) await logPayoutEvent(p, "execution_unknown", null, { error: "stuck_submitting" });

  const open = await db
    .select()
    .from(orgPayouts)
    .where(inArray(orgPayouts.status, ["pending", "processing"]))
    .limit(limit);
  let refreshed = 0;
  const keys = new Map<string, string | null>();
  for (const p of open) {
    if (!p.providerPayoutId) continue;
    if (!keys.has(p.orgId)) keys.set(p.orgId, await getOrgPayoutKey(p.orgId));
    const key = keys.get(p.orgId);
    if (!key) continue;
    const res = await getPayout(key, p.providerPayoutId);
    if (!res.ok) continue;
    await applyProviderState(p, res.payout);
    refreshed++;
  }
  return { executed: claimed.length, refreshed };
}
