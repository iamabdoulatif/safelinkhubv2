"use server";

import { and, desc, eq, isNotNull } from "drizzle-orm";
import { requireCapability } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { autoSetupAuthorizations, routerRestoreJobs, routers } from "@/lib/db/schema";
import { parseSetupSnapshot, setupState, type AutoSetupSnapshot, type SetupState } from "@/lib/mikrotik/autosetup-request";
import { decryptSecret, encryptSecret } from "@/lib/mikrotik/crypto";
import { getRouterForOrg } from "@/lib/org/member-sites";

/** Enregistre les réglages de l'étape 3 : ils survivent au navigateur et à l'appareil. */
export async function saveAutoSetupDraft(routerId: string, raw: string): Promise<{ saved: boolean }> {
  const session = await requireCapability("routers");
  const setup = parseSetupSnapshot(typeof raw === "string" ? raw : null);
  if (!session || !setup || !(await getRouterForOrg(routerId, session))) return { saved: false };
  // Propres à l'onglet : ils n'ont pas de sens sur un autre appareil.
  delete setup.jobId;
  delete setup.confirmedAt;
  await getDb().update(routers).set({ setupDraft: encryptSecret(JSON.stringify(setup)) }).where(eq(routers.id, routerId));
  return { saved: true };
}

export type SetupProgress = {
  state: SetupState | null;
  jobId: string | null;
  /** Début de la tâche, pour ne pas confondre une relance avec l'installation passée. */
  jobAt: number | null;
  error: string | null;
  setup: AutoSetupSnapshot | null;
};

/** Où en est l'installation demandée pour ce routeur, tel qu'enregistré sur le serveur. */
export async function getAutoSetupProgress(routerId: string): Promise<SetupProgress> {
  const none: SetupProgress = { state: null, jobId: null, jobAt: null, error: null, setup: null };
  const session = await requireCapability("routers");
  const router = session ? await getRouterForOrg(routerId, session) : null;
  if (!session || !router) return none;
  const read = (secret: string | null) => {
    try {
      return secret ? parseSetupSnapshot(decryptSecret(secret)) : null;
    } catch {
      return null;
    }
  };
  const t = autoSetupAuthorizations;
  const rows = await getDb()
    .select({ row: t, jobAt: routerRestoreJobs.createdAt })
    .from(t)
    .leftJoin(routerRestoreJobs, eq(routerRestoreJobs.id, t.installJobId))
    .where(and(eq(t.routerId, routerId), eq(t.orgId, router.orgId), isNotNull(t.installStatus)))
    .orderBy(desc(t.createdAt))
    .limit(10);
  // Un paiement abandonné ne cache pas la demande qui, elle, avance.
  const best = rows.find(({ row }) => row.status === "approved" && setupState(row)) ?? rows.find(({ row }) => setupState(row) === "awaiting_admin") ?? rows.find(({ row }) => setupState(row));
  const draft = read(router.setupDraft);
  if (!best) return { ...none, setup: draft };
  return {
    state: setupState(best.row),
    jobId: best.row.installJobId,
    jobAt: best.jobAt?.getTime() ?? null,
    error: best.row.installError ?? (best.row.status === "rejected" ? best.row.adminNote : null),
    setup: read(best.row.setupRequest) ?? draft,
  };
}
