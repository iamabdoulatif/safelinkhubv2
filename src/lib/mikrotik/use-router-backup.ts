"use client";

import { useEffect, useRef, useState } from "react";
import { getRestoreJob, startBackupJob } from "./backup-actions";

const POLL_MS = 2_500;

/** Copie d'un routeur, suivie jusqu'au bout. `error` garde le message brut du serveur ("" si inconnu). */
export function useRouterBackup(routerId: string, onDone: (at: number) => void) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function save() {
    setError(null);
    setRunning(true);
    try {
      const job = await startBackupJob(routerId);
      if (!("jobId" in job) || !job.jobId) throw new Error("error" in job ? job.error : undefined);
      for (;;) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (!alive.current) return;
        const state = await getRestoreJob(job.jobId);
        if ("error" in state && !("status" in state)) throw new Error(state.error ?? undefined);
        if (!("status" in state)) continue;
        if (state.stale) throw new Error("La sauvegarde ne donne plus de nouvelles. Relancez-la.");
        if (state.status === "error") throw new Error(state.error ?? undefined);
        if (state.status === "done") {
          onDone(Date.now());
          break;
        }
      }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "");
    }
    if (alive.current) setRunning(false);
  }
  return { running, error, save };
}
