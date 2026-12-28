import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { sendNoticeEmail } from "@/lib/auth/email";
import { runAsUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { autoSetupAuthorizations, bridges, routerRestoreJobs, routers } from "@/lib/db/schema";
import { startAutoSetupJob } from "@/lib/mikrotik/autosetup-job-actions";
import { nextInstallStep, parseSetupSnapshot, unattendedOptions, type InstallStatus, type JobView } from "@/lib/mikrotik/autosetup-request";
import { decryptSecret } from "@/lib/mikrotik/crypto";
import { detectRouterModel } from "@/lib/mikrotik/device-detect";
import { startDualWanAfterAutoSetup } from "@/lib/mikrotik/dualwan-actions";
import { starlinkPair } from "@/lib/mikrotik/dualwan-defaults";

/**
 * INSTALLATION SANS L'UTILISATEUR
 *
 * Accord du super-admin, webhook de paiement et solde débité arrivent tous ici.
 * La demande porte sa configuration figée ; chaque passage la réclame par une
 * mise à jour conditionnelle, donc deux accords ou deux notifications ne
 * lancent qu'une installation. Le cron (2 min) reprend ce qui attend : routeur
 * hors ligne, mise à jour RouterOS, redémarrage du serveur.
 */

const t = autoSetupAuthorizations;
type Row = typeof t.$inferSelect;

const LEASE_MS = 5 * 60_000;
const RETRY_MS = 2 * 60_000;
const JOB_STALE_MS = 120_000;
// Le routeur redémarre à la fin de l'auto-setup : la suite attend son retour.
const REBOOT_MS = 3 * 60_000;
const later = (ms: number) => new Date(Date.now() + ms);

const readSetup = (row: Row) => {
  try {
    return row.setupRequest ? parseSetupSnapshot(decryptSecret(row.setupRequest)) : null;
  } catch {
    return null; // clé de chiffrement changée
  }
};

/** Passe d'un état à un autre ; null si un autre passage l'a déjà fait. */
async function move(id: string, from: InstallStatus[], set: Partial<typeof t.$inferInsert>): Promise<Row | null> {
  const [row] = await getDb()
    .update(t)
    .set(set)
    .where(and(eq(t.id, id), inArray(t.installStatus, from)))
    .returning();
  return row ?? null;
}

/** Réserve une demande échue pour ce passage. */
async function claim(id: string, from: InstallStatus[], to: InstallStatus): Promise<Row | null> {
  const [row] = await getDb()
    .update(t)
    .set({ installStatus: to, installNextAt: later(LEASE_MS) })
    .where(and(eq(t.id, id), eq(t.status, "approved"), inArray(t.installStatus, from), lte(t.installNextAt, new Date())))
    .returning();
  return row ?? null;
}

async function notify(row: Row, title: string, lines: string[]) {
  await sendNoticeEmail(
    row.requesterEmail,
    title,
    title,
    lines,
    "Voir l'installation",
    `/admin/settings/router-setup?router=${row.routerId}&etape=4`,
  ).catch(() => false);
}

async function fail(row: Row, from: InstallStatus[], error: string) {
  if (!(await move(row.id, from, { installStatus: "failed", installError: error }))) return;
  await notify(row, "Installation arrêtée", [
    `L'installation de ${row.routerName ?? "votre routeur"} s'est arrêtée : ${error}`,
    "Vos réglages sont gardés et rien n'est à repayer : corrigez le point indiqué, puis relancez.",
  ]);
}

export async function launchApprovedAutoSetup(id: string): Promise<void> {
  const db = getDb();
  const row = await claim(id, ["queued", "waiting_router", "starting"], "starting");
  if (!row) return;
  const from: InstallStatus[] = ["starting"];
  const wait = (ms: number, error: string | null = null) =>
    move(row.id, from, { installStatus: "waiting_router", installNextAt: later(ms), installError: error });

  const { routerId, userId } = row;
  if (row.consumedAt) return void (await move(row.id, from, { installStatus: "completed" }));
  if (!routerId || !userId) return fail(row, from, "Le routeur ou le compte n'existe plus.");

  // Payé deux fois, ou payé puis accordé : la première demande a tout installé.
  const [twin] = await db
    .select({ id: t.id })
    .from(t)
    .where(and(
      eq(t.routerId, routerId), eq(t.userId, userId), ne(t.id, row.id),
      sql`(${inArray(t.installStatus, ["starting", "installing", "dualwan"])} or ${gt(t.consumedAt, row.createdAt)})`,
    ))
    .limit(1);
  if (twin) return void (await move(row.id, from, { installStatus: "duplicate" }));

  const setup = readSetup(row);
  if (!setup) return fail(row, from, "La configuration enregistrée est illisible. Vérifiez vos réglages puis relancez.");

  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router) return fail(row, from, "Routeur introuvable.");
  if (router.status !== "online") return void (await wait(RETRY_MS));
  const [bridge] = await db
    .select()
    .from(bridges)
    .where(and(eq(bridges.routerId, routerId), eq(bridges.hotspotEnabled, true)))
    .limit(1);
  if (!bridge?.gatewayIp) return fail(row, from, "Le réseau du hotspot n'est pas configuré. Revenez à l'étape 2.");

  await runAsUser(userId, async () => {
    // Vérification préalable : le routeur répond, et l'on sait ce qu'il est.
    const seen = await detectRouterModel(routerId);
    if (!("detected" in seen) || !seen.detected) {
      return wait(RETRY_MS, "error" in seen ? (seen.error ?? null) : null);
    }
    const job = await startAutoSetupJob(
      routerId,
      unattendedOptions(
        setup,
        { hotspotAddress: bridge.gatewayIp, hotspotPrefixBits: bridge.subnetBits, serverName: router.hotspotServerName },
        seen.detected,
        row.supportsContainers,
      ),
      setup.internetProvider,
    );
    if ("jobId" in job && job.jobId) {
      return move(row.id, from, {
        installStatus: "installing", installJobId: job.jobId, installAttempts: row.installAttempts + 1, installError: null,
      });
    }
    if ("busy" in job && job.busy) return wait(RETRY_MS, job.error);
    return fail(row, from, ("error" in job && job.error) || "Ce compte n'a plus le droit d'installer ce routeur.");
  });
}

async function settleInstalling(row: Row) {
  const [job] = row.installJobId
    ? await getDb().select().from(routerRestoreJobs).where(eq(routerRestoreJobs.id, row.installJobId)).limit(1)
    : [];
  const result = (job?.progress as { result?: JobView["result"] } | null)?.result ?? null;
  const setup = readSetup(row);
  const next = nextInstallStep(
    job ? { status: job.status, error: job.error, result } : null,
    !!job && Date.now() - job.updatedAt.getTime() > JOB_STALE_MS,
    row.installAttempts,
    setup?.wanMode === "dual",
  );
  if (next.status === "installing") return;
  if (next.status === "failed") return fail(row, ["installing"], next.error);
  if (next.status === "waiting_router") {
    await move(row.id, ["installing"], { installStatus: "waiting_router", installNextAt: later(next.delayMs), installError: next.error });
    return;
  }
  const done = await move(row.id, ["installing"], { installStatus: next.status, installNextAt: later(REBOOT_MS), installAttempts: 0, installError: null });
  if (done) {
    await notify(row, "Hotspot installé", [
      `${row.routerName ?? "Votre routeur"} est configuré. Il redémarre, puis le Wi-Fi est prêt à l'essai.`,
      ...(next.status === "dualwan" ? ["Le partage entre vos deux antennes se pose juste après."] : []),
    ]);
  }
}

/** Second volet payé : le partage de charge, une fois le routeur revenu. */
async function launchDualWan(id: string) {
  const row = await claim(id, ["dualwan"], "dualwan");
  if (!row?.routerId || !row.userId) return;
  const { routerId, userId } = row;
  const cas = readSetup(row)?.starlinkCas ?? "cas1";
  const [router] = await getDb().select({ status: routers.status }).from(routers).where(eq(routers.id, routerId)).limit(1);
  if (router && router.status !== "online") return;
  const res = await runAsUser(userId, () => startDualWanAfterAutoSetup(routerId, starlinkPair(cas) ? cas : "cas1"));
  if (!("error" in res)) return void (await move(id, ["dualwan"], { installStatus: "completed" }));
  if (row.installAttempts < 5) return void (await move(id, ["dualwan"], { installAttempts: row.installAttempts + 1, installError: res.error }));
  await move(id, ["dualwan"], { installStatus: "completed", installError: `Partage de charge non posé : ${res.error}` });
}

/**
 * Passage du cron. Chaque demande est isolée : une qui échoue n'arrête pas les autres.
 * ponytail: 3 lancements par passage, une vraie file si le volume l'exige.
 */
export async function resumeAutoSetups(): Promise<number> {
  const db = getDb();
  const due = (statuses: InstallStatus[], limit: number, onlyDue = true) =>
    db
      .select()
      .from(t)
      .where(and(eq(t.status, "approved"), isNotNull(t.setupRequest), inArray(t.installStatus, statuses), onlyDue ? lte(t.installNextAt, new Date()) : undefined))
      .orderBy(asc(t.installNextAt))
      .limit(limit);
  const safe = (id: string, work: Promise<unknown>) =>
    work.catch((e) => console.error("[auto-setup] reprise", { id, error: String(e) }));

  await Promise.all((await due(["installing"], 50, false)).map((r) => safe(r.id, settleInstalling(r))));
  await Promise.all((await due(["dualwan"], 3)).map((r) => safe(r.id, launchDualWan(r.id))));
  const waiting = await due(["queued", "starting", "waiting_router"], 3);
  await Promise.all(waiting.map((r) => safe(r.id, launchApprovedAutoSetup(r.id))));
  return waiting.length;
}

/**
 * Fige sur la demande les réglages enregistrés pour ce routeur. Sans réglages
 * lisibles, la demande reste comme avant : débloquée, à lancer à la main.
 */
export async function attachSetup(authorizationId: string, routerId: string): Promise<boolean> {
  const db = getDb();
  const [router] = await db.select({ draft: routers.setupDraft }).from(routers).where(eq(routers.id, routerId)).limit(1);
  let ok = false;
  try {
    ok = !!router?.draft && !!parseSetupSnapshot(decryptSecret(router.draft));
  } catch {
    /* clé de chiffrement changée */
  }
  if (!ok) return false;
  await db
    .update(t)
    .set({ setupRequest: router.draft, installStatus: "queued", installNextAt: new Date(), installError: null, installAttempts: 0, installJobId: null })
    .where(and(eq(t.id, authorizationId), isNull(t.consumedAt)));
  return true;
}
