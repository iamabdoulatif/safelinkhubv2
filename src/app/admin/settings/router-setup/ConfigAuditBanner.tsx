"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Wrench, XCircle } from "lucide-react";
import { ButtonLoader } from "@/components/FancyLoader";
import { auditRouterConfig, type ConfigAuditItem } from "@/lib/mikrotik/config-audit";
import { startRepairJob } from "@/lib/mikrotik/autosetup-job-actions";
import { followAutoSetupJob, JOB_LOST_MESSAGE, JOB_STALE_MESSAGE } from "./follow-job";
import { useTr } from "@/lib/i18n/phrases/client";

const STATUS_STYLES: Record<ConfigAuditItem["status"], { icon: typeof CheckCircle2; pill: string; text: string }> = {
  ok: { icon: CheckCircle2, pill: "bg-clay text-ok", text: "text-ok" },
  incomplete: { icon: AlertTriangle, pill: "bg-clay text-warn", text: "text-warn" },
  missing: { icon: XCircle, pill: "bg-err-soft text-err", text: "text-err" },
};

/**
 * Reads the router's *live* state (not just SafeLinkHub's DB) so a device
 * that already had partial configuration before being connected here —
 * manually, or from an interrupted previous auto-setup run — gets called
 * out by name instead of silently looking fine.
 */
type RepairResult = {
  success?: boolean;
  error?: string;
  log?: string[];
  firmwareUpdating?: boolean;
  message?: string;
};

export default function ConfigAuditBanner({
  routerId,
  onItemsChange,
}: {
  routerId: string;
  // Lets a parent step gate its own "next/done" action on a specific item's
  // live status (e.g. "portal" must be "ok") without this banner needing to
  // know anything about that gating logic itself.
  onItemsChange?: (items: ConfigAuditItem[]) => void;
}) {
  const tr = useTr();
  const [state, setState] = useState<
    | { loading: true }
    | { loading: false; items?: ConfigAuditItem[]; canRepair?: boolean; error?: string }
  >({ loading: true });
  const [refreshing, setRefreshing] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [repairResult, setRepairResult] = useState<RepairResult | null>(null);

  function runAudit(onComplete?: () => void) {
    auditRouterConfig(routerId).then((res) => {
      if (res?.error) setState({ loading: false, error: res.error });
      else if (res?.items) {
        setState({ loading: false, items: res.items, canRepair: res.canRepair });
        onItemsChange?.(res.items);
      }
      onComplete?.();
    });
  }

  useEffect(() => {
    runAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId]);

  function refresh() {
    setRefreshing(true);
    runAudit(() => setRefreshing(false));
  }

  // Réparation en tâche de fond : rejouer l'auto-setup dépasse souvent les
  // ~100 s que Cloudflare laisse à une réponse.
  async function repair() {
    setRepairing(true);
    setRepairResult(null);
    const started = await startRepairJob(routerId);
    if (!("jobId" in started) || !started.jobId) {
      setRepairResult({ error: "error" in started ? started.error : "Lancement impossible." });
      setRepairing(false);
      return;
    }
    const out = await followAutoSetupJob<RepairResult>(started.jobId);
    const res: RepairResult =
      out.kind === "done"
        ? (out.result ?? { error: out.error ?? "Cause inconnue." })
        : { error: out.kind === "stale" ? JOB_STALE_MESSAGE : JOB_LOST_MESSAGE };
    setRepairResult(res);
    setRepairing(false);
    if (res.success) runAudit();
  }

  if (state.loading) {
    return (
      <p className="mb-4 flex items-center gap-2 text-sm text-ink-soft">
        <ButtonLoader size="sm" color="currentColor" />
        {tr("Vérification de la configuration existante sur le routeur...")}
      </p>
    );
  }

  if (state.error || !state.items) {
    // Visible and retryable instead of silently disappearing — most
    // common right after the auto-setup's own reboot, while the router is
    // still coming back up and briefly unreachable.
    return state.error ? (
      <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-clay px-3 py-2 text-xs text-warn">
        <span>{tr(state.error)}</span>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-warn bg-paper px-2 py-1 font-medium hover:bg-clay disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
          {tr("Réessayer")}
        </button>
      </div>
    ) : null;
  }

  const issues = state.items.filter((i) => i.status !== "ok");

  return (
    <div className="animate-fade-slide-up mb-4 rounded-lg border border-line-soft bg-clay px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-soft">
          {tr("Configuration détectée sur le routeur")}
          {issues.length === 0 && (
            <span className="ml-1.5 text-ok">{tr("— tout est en ordre")}</span>
          )}
        </p>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          title={tr("Revérifier")}
          className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-soft hover:bg-clay hover:text-ink-soft disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {state.items.map((item) => {
          const { icon: Icon, pill } = STATUS_STYLES[item.status];
          return (
            <span
              key={item.key}
              title={tr(item.detail)}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${pill}`}
            >
              <Icon className="h-3 w-3" />
              {tr(item.label)}
            </span>
          );
        })}
      </div>

      {issues.length > 0 && (
        <ul className="mt-2 space-y-1">
          {issues.map((item) => (
            <li key={item.key} className={`text-xs ${STATUS_STYLES[item.status].text}`}>
              <span className="font-medium">{tr(item.label)}</span>
              {item.detail ? ` — ${item.detail}` : item.status === "missing" ? " — absent." : " — incomplet."}
            </li>
          ))}
        </ul>
      )}

      {issues.length > 0 && (
        <div className="mt-2.5 border-t border-line-soft pt-2.5">
          {state.canRepair ? (
            <>
              <button
                type="button"
                onClick={repair}
                disabled={repairing}
                className="btn btn-sm btn-secondary flex items-center gap-1.5"
              >
                {repairing ? (
                  <ButtonLoader size="xs" color="white" />
                ) : (
                  <Wrench className="h-3.5 w-3.5" />
                )}
                {repairing ? tr("Réparation en cours...") : "Continuer l'auto-setup"}
              </button>
              <p className="mt-1.5 text-xs text-ink-soft">
                {tr("Rejoue la même configuration que le dernier auto-setup — ne touche que ce qui est manquant ci-dessus, le reste est laissé tel quel.")}
              </p>
            </>
          ) : (
            <p className="text-xs text-ink-soft">
              {tr("Lancez d'abord l'assistant complet (Configuration routeur) une fois pour pouvoir réparer une étape manquante depuis ici.")}
            </p>
          )}

          {repairResult && (
            <div
              className={`mt-2 rounded-lg px-2.5 py-2 text-xs ${
                repairResult.success
                  ? "bg-clay text-ok"
                  : repairResult.firmwareUpdating
                    ? "bg-clay text-warn"
                    : "bg-err-soft text-err"
              }`}
            >
              {repairResult.success ? (
                <p>{tr("Réparation terminée — relancez la vérification pour confirmer.")}</p>
              ) : repairResult.firmwareUpdating ? (
                <p>{tr(repairResult.message)}</p>
              ) : (
                <p>{tr(repairResult.error) ?? tr("Échec de la réparation.")}</p>
              )}
              {repairResult.log && repairResult.log.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-ink-soft">
                  {repairResult.log
                    .filter((line) => line.startsWith("SKIP"))
                    .map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
