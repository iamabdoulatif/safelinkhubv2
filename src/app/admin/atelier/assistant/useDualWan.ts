import { useEffect, useRef, useState } from "react";
import { plainError } from "@/lib/atelier/assistant";
import { readDualWanJobs, startDualWan } from "@/lib/mikrotik/dualwan-actions";
import type { DualWanForm } from "@/lib/mikrotik/dualwan-defaults";

export type WanRun = { busy: boolean; ok: boolean; commands: string[]; error: string | null };

/** Lance le moteur multi-WAN (simulation ou application) et suit la demande jusqu'au bout. */
export function useDualWan(routerId: string) {
  const [run, setRun] = useState<WanRun | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function start(form: DualWanForm) {
    const fail = (message?: string | null) => alive.current && setRun({ busy: false, ok: false, commands: [], error: plainError(message) });
    setRun({ busy: true, ok: false, commands: [], error: null });
    try {
      const res = await startDualWan(routerId, form);
      if (res.error) return fail(res.error);
      for (;;) {
        await new Promise((r) => setTimeout(r, 4_000));
        if (!alive.current) return;
        const { jobs, error } = await readDualWanJobs(routerId);
        if (error) return fail(error);
        const job = jobs?.[0];
        if (!job || job.status === "running") continue;
        const { message, step, applied } = job.result?.details ?? {};
        if (job.status !== "ok" && job.status !== "dry_run") return fail([step, message ?? "le moteur n’a pas terminé"].filter(Boolean).join(" : "));
        return setRun({ busy: false, ok: true, commands: Array.isArray(applied) ? (applied as string[]) : [], error: null });
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : null);
    }
  }
  return { run, start };
}
