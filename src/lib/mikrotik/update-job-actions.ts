"use server";

import { after } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerRestoreJobs, routers } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { connectToRouter } from "./router-sync";
import { PACKAGE_NAME, readUpdateState, runRouterUpdate, type Row, type Transport } from "./router-update";

/**
 * Mise à jour RouterOS + firmware + paquets en TÂCHE DE FOND (l'ex-agent local,
 * en ligne). Plusieurs redémarrages attendus = bien plus que les ~100 s de
 * Cloudflare : réponse immédiate, travail dans after(), suivi par getRestoreJob
 * (progress.phase = "update").
 */

const JOB_STALE_MS = 120_000;
type RouterRow = typeof routers.$inferSelect;

export type UpdateJobProgress = {
  phase: "update";
  step: string;
  message?: string;
  result?: { error?: string; version?: string; changes?: string[] };
};

async function ownedRouter(routerId: string, session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  const [router] = await getDb().select().from(routers).where(eq(routers.id, routerId)).limit(1);
  return router && (router.orgId === session.orgId || isSuperAdmin(session.role)) ? router : null;
}

// Coupure attendue (redémarrage) : jamais prise pour un refus du routeur.
const DROPPED = /timed out|closed|terminated|reset|ECONN|EPIPE|socket|channel|stream/i;

/** Une connexion neuve par appel, à travers le tunnel : le routeur redémarre entre les étapes. */
function tunnelTransport(router: RouterRow): Transport {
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
    const policies = String(row?.policy ?? "").split(/[,;]/).filter((p) => p && !p.startsWith("!"));
    if (!row || policies.includes("reboot")) return;
    await client.talk(["/user/group/set", `=.id=${row[".id"]}`, `=policy=${[...policies, "reboot"].join(",")}`], 20000);
  } catch {
    /* voir ci-dessus */
  } finally {
    client.close();
  }
}

/** Versions, firmware et paquets du routeur, après une recherche de mise à jour. */
export async function getRouterUpdateState(routerId: string) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const router = await ownedRouter(routerId, session);
  if (!router) return { error: "Routeur introuvable." };
  try {
    return { success: true as const, ...(await readUpdateState(tunnelTransport(router))) };
  } catch (err) {
    return { error: `Routeur injoignable : ${err instanceof Error ? err.message : "erreur"}. Il doit être en ligne.` };
  }
}

export async function startRouterUpdateJob(routerId: string, options: { routeros: boolean; packages?: string[] }) {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const router = await ownedRouter(routerId, session);
  if (!router) return { error: "Routeur introuvable." };
  const packages = options.packages;
  if (packages && (!Array.isArray(packages) || packages.length > 30 || !packages.every((p) => PACKAGE_NAME.test(p)))) {
    return { error: "Liste de paquets invalide." };
  }

  const db = getDb();
  const [running] = await db
    .select({ updatedAt: routerRestoreJobs.updatedAt })
    .from(routerRestoreJobs)
    .where(and(eq(routerRestoreJobs.targetRouterId, routerId), eq(routerRestoreJobs.status, "running")))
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
      targetRouterId: routerId,
      status: "running",
      progress: { phase: "update", step: "check" } satisfies UpdateJobProgress,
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
      await grantReboot(router);
      result = await runRouterUpdate(tunnelTransport(router), (p) => {
        touch({ phase: "update", step: p.step, message: p.message }).catch(() => {});
      }, { routeros: options.routeros === true, packages });
    } catch (err) {
      result = { error: err instanceof Error ? err.message : "Erreur inattendue pendant la mise à jour." };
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
