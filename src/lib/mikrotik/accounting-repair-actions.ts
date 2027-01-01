"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerBackups, routerRestoreJobs, routers } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { denyRouterForSession } from "@/lib/org/member-sites";
import { readMikhmonSales } from "@/lib/sales/zone-revenue";
import { connectToRouter } from "./router-sync";
import { applyTicketRepair, inspectBrokenOnLogin, readRepairPlan, salesReportSummary, soldTickets, type HotspotSighting, type RepairReport } from "./hotspot-accounting-repair";
import { rewriteIsoSalesRecords, SALES_READ_MS } from "./mikhmon-sales";
import { repairOwnerSweep } from "./router-audit-fixes";
import { captureRouterBackup, decodeSnapshot } from "./router-backup";

const CLOCK = "L'horloge du routeur est fausse : aucune échéance ne serait fiable. Remettez-le à l'heure, puis recommencez.";
const STALE_MS = 120_000;

type RouterRow = typeof routers.$inferSelect;

async function allowedRouter(routerId: string): Promise<{ error: string } | { router: RouterRow }> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const [router] = await getDb().select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router || (await denyRouterForSession(router, session))) return { error: "Routeur introuvable." };
  return { router };
}

/** Ce que les sauvegardes de ce routeur disent des tickets déjà en service. */
async function pastSightings(router: RouterRow): Promise<HotspotSighting[]> {
  const rows = await getDb()
    .select({ payload: routerBackups.payload })
    .from(routerBackups)
    .where(and(eq(routerBackups.routerId, router.id), eq(routerBackups.orgId, router.orgId)));
  return rows.flatMap(({ payload }) => {
    try {
      const { capturedAt, sections } = decodeSnapshot(payload, router.orgId);
      return [{ at: new Date(capturedAt), active: sections.hotspotActive ?? [], cookies: sections.hotspotCookies ?? [] }];
    } catch {
      return []; // Sauvegarde illisible : une preuve de moins, jamais une coupure de plus.
    }
  });
}

export type AccountingPreview = {
  forfaits: { nom: string; reparable: boolean }[];
  total: number;
  neufs: number;
  ventes: number;
  montant: number;
  tickets: { nom: string; forfait: string; prix: number; debut: string; fin: string; etat: "expired" | "running" | "uncertain"; connecte: boolean; vendu: boolean }[];
};

/** Diagnostic et simulation. Lecture seule. */
export async function previewAccountingRepair(routerId: string): Promise<AccountingPreview | { error: string }> {
  const gate = await allowedRouter(routerId);
  if ("error" in gate) return gate;
  const client = await connectToRouter(gate.router).catch(() => null);
  if (!client) return { error: "Routeur injoignable : il doit être en ligne pour lire ses tickets." };
  try {
    const read = await readRepairPlan(client, await pastSightings(gate.router));
    if (!read) return { error: CLOCK };
    const sold = await soldTickets(client);
    const tickets = read.plan.tickets.map((t) => ({
      nom: t.name, forfait: t.profile, prix: t.price, debut: t.usedBy.toISOString(), fin: t.expiresAt.toISOString(),
      etat: t.state, connecte: t.online, vendu: sold.has(t.name),
    }));
    const missing = tickets.filter((t) => !t.vendu);
    return {
      forfaits: read.broken.map((p) => ({ nom: p.name, reparable: p.script !== null })),
      total: read.plan.total,
      neufs: read.plan.unused,
      ventes: missing.length,
      montant: missing.reduce((sum, t) => sum + t.prix, 0),
      tickets,
    };
  } catch (err) {
    if (err instanceof Error && /no such command/i.test(err.message)) return { error: "Ce RouterOS est trop ancien pour contrôler ses scripts. Mettez-le à jour, puis recommencez." };
    return { error: "Le routeur n'a pas rendu la liste. Réessayez." };
  } finally {
    client.close();
  }
}

type JobResult = { accounting?: RepairReport; summary?: string };

/**
 * Lance `work` en tâche de fond (getRestoreJob la suit) : des centaines
 * d'écritures dépassent les ~100 s de Cloudflare. Une seule opération à la fois
 * par routeur.
 */
async function startJob(router: RouterRow, work: () => Promise<JobResult>): Promise<{ error: string } | { jobId: string }> {
  const db = getDb();
  const [running] = await db
    .select({ updatedAt: routerRestoreJobs.updatedAt })
    .from(routerRestoreJobs)
    .where(and(eq(routerRestoreJobs.targetRouterId, router.id), eq(routerRestoreJobs.status, "running")))
    .orderBy(desc(routerRestoreJobs.updatedAt))
    .limit(1);
  if (running && Date.now() - running.updatedAt.getTime() < STALE_MS)
    return { error: "Une opération est déjà en cours sur ce routeur — attendez qu'elle finisse." };

  const [job] = await db
    .insert(routerRestoreJobs)
    .values({ orgId: router.orgId, backupId: null, targetRouterId: router.id, status: "running", progress: { phase: "accounting" } })
    .returning({ id: routerRestoreJobs.id });

  after(async () => {
    const heartbeat = setInterval(() => {
      db.update(routerRestoreJobs).set({ updatedAt: new Date() }).where(eq(routerRestoreJobs.id, job.id)).catch(() => {});
    }, 30_000);
    let result: JobResult = {};
    let error: string | null = null;
    try {
      result = await work();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Réparation interrompue.";
      error = /timed out/i.test(message) ? "Le routeur met trop de temps à répondre. Attendez quelques minutes, puis relancez : ce qui est déjà fait est gardé." : message;
    } finally {
      clearInterval(heartbeat);
    }
    await db
      .update(routerRestoreJobs)
      .set({ status: error ? "error" : "done", error, progress: { phase: "done", ...result }, updatedAt: new Date(), finishedAt: new Date() })
      .where(eq(routerRestoreJobs.id, job.id))
      .catch(() => {});
    revalidatePath(`/admin/router/${router.id}`);
  });
  return { jobId: job.id };
}

/** Sauvegarde, puis réparation. Le plan est relu au départ ; sans sauvegarde réussie, rien n'est écrit. */
export async function startAccountingRepair(routerId: string, withSales: boolean): Promise<{ error: string } | { jobId: string }> {
  const gate = await allowedRouter(routerId);
  if ("error" in gate) return gate;
  const { router } = gate;
  return startJob(router, async () => {
    // Avant la sauvegarde : elle efface la plus ancienne, qui porte des preuves.
    const past = await pastSightings(router);
    const backup = await captureRouterBackup(router.id, { trigger: "manual" });
    if ("error" in backup) throw new Error(`Sauvegarde impossible, rien n'a été modifié. ${backup.error}`);
    const client = await connectToRouter(router);
    let accounting: RepairReport;
    try {
      const read = await readRepairPlan(client, past);
      if (!read) throw new Error(CLOCK);
      accounting = await applyTicketRepair(client, read.plan, read.broken, withSales);
      await repairOwnerSweep(client);
    } finally {
      client.close();
    }
    // Les revenus SafeLinkHub tout de suite, sans attendre le relevé de l'heure.
    await readMikhmonSales(router).catch(() => {});
    return { accounting };
  });
}

/**
 * Rapport de ventes vide ou incomplet : remet au format MikHmon les ventes
 * déjà inscrites, puis refait les totaux SafeLinkHub. N'ajoute ni ne supprime
 * aucune vente.
 */
export async function startSalesReportRepair(routerId: string): Promise<{ error: string } | { jobId: string }> {
  const gate = await allowedRouter(routerId);
  if ("error" in gate) return gate;
  const { router } = gate;
  return startJob(router, async () => {
    const client = await connectToRouter(router);
    let refused = 0;
    let total = 0;
    let fixed = 0;
    let failed = 0;
    try {
      const profiles = await client.talk(["/ip/hotspot/user/profile/print", "=.proplist=.id,name,on-login"], SALES_READ_MS);
      refused = (await inspectBrokenOnLogin(client, profiles).catch(() => [])).length;
      await repairOwnerSweep(client);
      ({ total, rewritten: fixed, failed } = await rewriteIsoSalesRecords(client));
    } finally {
      client.close();
    }
    await readMikhmonSales(router, SALES_READ_MS);
    return { summary: salesReportSummary({ refused, total, fixed, failed }) };
  });
}
