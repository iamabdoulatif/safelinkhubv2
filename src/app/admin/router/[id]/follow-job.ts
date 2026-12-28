import { getRestoreJob } from "@/lib/mikrotik/backup-actions";
import type { RepairReport } from "@/lib/mikrotik/hotspot-accounting-repair";

type Started = { error: string } | { jobId: string };
type Followed = { error: string } | { error?: undefined; accounting?: RepairReport; summary?: string };

/** Lance une réparation de fond et attend sa fin, coupures réseau comprises. */
export async function followJob(start: () => Promise<Started>): Promise<Followed> {
  const started = await start().catch(() => ({ error: "Réponse perdue. Rouvrez cette fenêtre pour voir ce qui reste." }));
  if ("error" in started) return started;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const job = await getRestoreJob(started.jobId).catch(() => null);
    if (!job) continue; // Coupure passagère : la réparation continue sur le serveur.
    if (!job.status) return { error: job.error ?? "Réponse perdue. Rouvrez cette fenêtre pour voir ce qui reste." };
    if (job.stale) return { error: "Réparation interrompue. Relancez : ce qui est déjà fait ne sera pas refait." };
    if (job.status === "running") continue;
    if (job.error) return { error: job.error };
    const { accounting, summary } = (job.progress ?? {}) as { accounting?: RepairReport; summary?: string };
    return { accounting, summary };
  }
}
