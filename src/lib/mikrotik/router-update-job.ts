import { after } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerRestoreJobs, routers } from "@/lib/db/schema";
import { connectToRouter } from "./router-sync";
import { activePolicies } from "./router-audit-fixes";
import { isRightsRefusal, runRouterUpdate, type Row, type Transport } from "./router-update";

/**
 * Tâche de fond de la mise à jour RouterOS + firmware + paquets, partagée par
 * le bouton du menu Maintenance et par la fin d'installation d'un routeur neuf.
 * Plusieurs redémarrages = bien plus que les ~100 s de Cloudflare : travail
 * dans after(), suivi par getRestoreJob (progress.phase = "update").
 */

const JOB_STALE_MS = 120_000;
type RouterRow = typeof routers.$inferSelect;

export type UpdateJobProgress = {
  phase: "update";
  step: string;
  message?: string;
  result?: { error?: string; version?: string; changes?: string[] };
};

// Coupure attendue (redémarrage) : jamais prise pour un refus du routeur.
const DROPPED = /timed out|closed|terminated|reset|ECONN|EPIPE|socket|channel|stream/i;

/** Une connexion neuve par appel, à travers le tunnel : le routeur redémarre entre les étapes. */
export function tunnelTransport(router: RouterRow): Transport {
  const open = () => connectToRouter(router, 20000, 2);
  return {
    async read(path) {
      const client = await open();
      try {
        return (await client.talk([path], 20000)) as Row[];
      } finally {
        client.close();
      }
    },
    async command(words) {
      const client = await open();
      try {
        await client.talk(words, 90000);
      } finally {
        client.close();
      }
    },
    async begin(words) {
      const client = await open();
      let failure: Error | undefined;
      void client.talk(words, 1_000_000).catch((error: Error) => {
        if (!DROPPED.test(error.message)) failure = error;
      });
      return { error: () => failure, close: () => client.close() };
    },
  };
}

/**
 * Le groupe de service des routeurs installés avant ce module n'a pas la
 * permission « reboot » : sans elle, install et apply-changes sont refusés.
 * On l'ajoute (nouvelle session = droits pris en compte). Échec silencieux :
 * le refus éventuel remontera, lisible, à l'étape concernée.
 */
async function grantReboot(router: RouterRow) {
  const client = await connectToRouter(router, 20000, 2);
  try {
    const [user] = await client.talk(["/user/print", `?name=${router.username}`], 20000);
    const group = user?.group;
    if (!group || ["full", "read", "write"].includes(group)) return;
    const [row] = await client.talk(["/user/group/print", `?name=${group}`], 20000);
    const policies = activePolicies(row?.policy);
    if (!row || policies.includes("reboot")) return;
    await client.talk(["/user/group/set", `=.id=${row[".id"]}`, `=policy=${[...policies, "reboot"].join(",")}`], 20000);
  } catch {
    /* voir ci-dessus */
  } finally {
    client.close();
  }
}

/** Attend que le routeur réponde à nouveau (redémarrage de fin d'installation). */
async function waitUntilReachable(t: Transport, timeoutMs = 10 * 60_000) {
  const deadline = Date.now() + timeoutMs;
  await new Promise((r) => setTimeout(r, 30_000));
  while (Date.now() < deadline) {
    try {
      await t.read("/system/resource/print");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
  throw new Error("Le routeur n'est pas revenu en ligne après l'installation : mise à jour non lancée.");
}

export async function launchRouterUpdateJob(
  router: RouterRow,
  options: { routeros: boolean; packages?: string[]; afterInstall?: boolean },
) {
  const db = getDb();
  const [running] = await db
    .select({ updatedAt: routerRestoreJobs.updatedAt })
    .from(routerRestoreJobs)
    .where(and(eq(routerRestoreJobs.targetRouterId, router.id), eq(routerRestoreJobs.status, "running")))
    .orderBy(desc(routerRestoreJobs.updatedAt))
    .limit(1);
  if (running && Date.now() - running.updatedAt.getTime() < JOB_STALE_MS) {
    return { error: "Une opération est déjà en cours sur ce routeur — attendez qu'elle finisse." };
  }

  const [job] = await db
    .insert(routerRestoreJobs)
    .values({
      orgId: router.orgId,
      backupId: null,
      targetRouterId: router.id,
      status: "running",
      progress: { phase: "update", step: options.afterInstall ? "wait" : "check" } satisfies UpdateJobProgress,
    })
    .returning({ id: routerRestoreJobs.id });

  after(async () => {
    const touch = (progress?: UpdateJobProgress) =>
      db
        .update(routerRestoreJobs)
        .set({ updatedAt: new Date(), ...(progress ? { progress } : {}) })
        .where(eq(routerRestoreJobs.id, job.id));
    const heartbeat = setInterval(() => touch().catch(() => {}), 30_000);

    let result: UpdateJobProgress["result"];
    try {
      const transport = tunnelTransport(router);
      if (options.afterInstall) await waitUntilReachable(transport);
      // Relié alors qu'il sert déjà des clients : pas de redémarrage surprise.
      if (options.afterInstall && (await transport.read("/ip/hotspot/print").catch(() => [])).length > 0) {
        result = { changes: [] };
      } else {
        await grantReboot(router);
        result = await runRouterUpdate(transport, (p) => {
          touch({ phase: "update", step: p.step, message: p.message }).catch(() => {});
        }, { routeros: options.routeros, packages: options.packages });
      }
    } catch (err) {
      result = {
        error: isRightsRefusal(err)
          ? "Le routeur a refusé : son compte de service n'a pas le droit de le mettre à jour. Rouvrez « Mettre à jour RouterOS » sur sa fiche et donnez une fois son compte administrateur."
          : err instanceof Error ? err.message : "Erreur inattendue pendant la mise à jour.",
      };
    } finally {
      clearInterval(heartbeat);
    }

    const failed = !!result?.error;
    await db
      .update(routerRestoreJobs)
      .set({
        status: failed ? "error" : "done",
        error: failed ? result?.error ?? "Échec." : null,
        progress: { phase: "update", step: "done", result } satisfies UpdateJobProgress,
        updatedAt: new Date(),
        finishedAt: new Date(),
      })
      .where(eq(routerRestoreJobs.id, job.id))
      .catch(() => {});
  });

  return { success: true as const, jobId: job.id };
}
