import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerBackups, routerDualwanJobs, routerRestoreJobs, vpnAccessAuditEvents } from "@/lib/db/schema";

export type JournalEntry = { id: string; at: number; title: string; detail?: string; failed?: boolean };

const JOB: Record<string, [string, string]> = {
  autosetup: ["Installation terminée", "Installation interrompue"],
  update: ["Mise à jour terminée", "Mise à jour interrompue"],
  backup: ["Sauvegarde terminée", "Sauvegarde interrompue"],
};
const ACCESS: Record<string, string> = {
  credentials_revealed: "Identifiants affichés",
  link_copied: "Lien d’accès copié",
};

/** Un job se dit réussi ou non d'après son statut ET son résultat : l'auto-setup finit « done » même en échec. */
export function jobEntry(job: { id: string; status: string; progress: unknown; error: string | null; at: Date }): JournalEntry | null {
  const p = (job.progress ?? {}) as { phase?: string; result?: { success?: boolean; error?: string; firmwareUpdating?: boolean } };
  // Une copie réussie figure déjà par sa sauvegarde ; un job en cours n'est pas encore de l'histoire.
  if (job.status === "running" || (job.status === "done" && "backup" in p)) return null;
  // L'auto-setup s'arrête là quand il met d'abord RouterOS à jour : rien n'est encore installé.
  if (p.result?.firmwareUpdating) return { id: job.id, at: job.at.getTime(), title: "Mise à jour de RouterOS", detail: "Installation à relancer ensuite." };
  const failed = job.status === "error" || p.result?.success === false || Boolean(p.result?.error);
  const [ok, ko] = JOB[p.phase ?? ""] ?? ("result" in p ? JOB.autosetup : ["Restauration terminée", "Restauration interrompue"]);
  return { id: job.id, at: job.at.getTime(), title: failed ? ko : ok, detail: failed ? (job.error ?? p.result?.error ?? undefined) : undefined, failed };
}

/** Ce qui a été fait sur ce routeur, du plus récent au plus ancien. */
export async function getRouterJournal(routerId: string, limit = 8): Promise<JournalEntry[]> {
  const db = getDb();
  const [backups, jobs, wans, accesses] = await Promise.all([
    db.select({ id: routerBackups.id, at: routerBackups.createdAt }).from(routerBackups).where(eq(routerBackups.routerId, routerId)).orderBy(desc(routerBackups.createdAt)).limit(limit),
    db
      .select({ id: routerRestoreJobs.id, status: routerRestoreJobs.status, progress: routerRestoreJobs.progress, error: routerRestoreJobs.error, at: routerRestoreJobs.updatedAt })
      .from(routerRestoreJobs)
      .where(eq(routerRestoreJobs.targetRouterId, routerId))
      .orderBy(desc(routerRestoreJobs.updatedAt))
      .limit(limit * 2),
    db.select({ id: routerDualwanJobs.id, status: routerDualwanJobs.status, at: routerDualwanJobs.createdAt }).from(routerDualwanJobs).where(eq(routerDualwanJobs.routerId, routerId)).orderBy(desc(routerDualwanJobs.createdAt)).limit(limit),
    db.select({ id: vpnAccessAuditEvents.id, action: vpnAccessAuditEvents.action, at: vpnAccessAuditEvents.createdAt }).from(vpnAccessAuditEvents).where(eq(vpnAccessAuditEvents.routerId, routerId)).orderBy(desc(vpnAccessAuditEvents.createdAt)).limit(limit),
  ]);
  return [
    ...backups.map((b) => ({ id: b.id, at: b.at.getTime(), title: "Sauvegarde enregistrée" })),
    ...jobs.flatMap((j) => jobEntry(j) ?? []),
    ...wans.map((w) => ({ id: w.id, at: w.at.getTime(), title: w.status === "error" ? "Multi-WAN interrompu" : "Multi-WAN lancé", failed: w.status === "error" })),
    ...accesses.map((a) => ({ id: a.id, at: a.at.getTime(), title: ACCESS[a.action] ?? (a.action.startsWith("serial_") ? "Numéro de série transféré" : "Accès à distance modifié") })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}
