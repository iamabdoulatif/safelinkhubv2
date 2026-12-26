"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw, X } from "lucide-react";
import CopyValue from "@/app/admin/settings/general/CopyValue";
import { fixRouterApiGroupPolicy } from "@/lib/mikrotik/actions";
import { getRouterUpdateState, startRouterUpdateJob } from "@/lib/mikrotik/update-job-actions";
import { followAutoSetupJob, JOB_LOST_MESSAGE, JOB_STALE_MESSAGE } from "@/app/admin/settings/router-setup/follow-job";
import { useDismiss } from "@/components/ui/useDismiss";
import RouterAdminForm from "./RouterAdminForm";
import { useTr } from "@/lib/i18n/phrases/client";

type State = Extract<Awaited<ReturnType<typeof getRouterUpdateState>>, { success: true }>;
type Result = { error?: string; version?: string; changes?: string[] };

const STEP_LABEL: Record<string, string> = {
  check: "Recherche de la dernière version…",
  routeros: "Installation de RouterOS puis redémarrage (jusqu'à 15 min)…",
  apply: "Firmware et paquets, puis redémarrage (jusqu'à 15 min)…",
};

export default function RouterUpdateDialog({
  routerId,
  routerName,
  onClose,
}: {
  routerId: string;
  routerName: string;
  onClose: () => void;
}) {
  const tr = useTr();
  const closeButton = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const [state, setState] = useState<State | null>(null);
  const [routeros, setRouteros] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [phase, setPhase] = useState<"loading" | "form" | "running" | "done" | "error">("loading");
  const [step, setStep] = useState("check");
  const [message, setMessage] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      getRouterUpdateState(routerId).then((res) => {
        if (cancelled.current) return;
        if (!res || "error" in res) {
          setPhase("error");
          setMessage(res?.error ?? tr("Lecture du routeur impossible."));
          return;
        }
        setState(res);
        setRouteros(!!res.latest && !res.version.startsWith(res.latest));
        setSelected(new Set(res.packages.filter((p) => p.installed).map((p) => p.name)));
        setPhase("form");
      }),
    [routerId, tr],
  );

  useEffect(() => {
    cancelled.current = false;
    closeButton.current?.focus();
    load();
    return () => {
      cancelled.current = true;
    };
  }, [load]);

  /** Rend ses droits au compte de service (avec le compte admin, ou après la commande passée sur place), puis relit. */
  async function grant(admin?: { username: string; password: string }) {
    setGranting(true);
    setGrantError(null);
    const res = admin ? await fixRouterApiGroupPolicy(routerId, admin) : null;
    if (cancelled.current) return;
    if (res?.error) setGrantError(res.error);
    else await load();
    if (!cancelled.current) setGranting(false);
  }

  const busy = phase === "running" || phase === "loading" || granting;
  const installed = state?.packages.filter((p) => p.installed).map((p) => p.name) ?? [];
  const packagesChanged = installed.length !== selected.size || installed.some((name) => !selected.has(name));

  async function submit() {
    setPhase("running");
    setStep("check");
    setMessage(null);
    const started = await startRouterUpdateJob(routerId, {
      routeros,
      packages: packagesChanged ? [...selected] : undefined,
    });
    if (!started || "error" in started) {
      setPhase("error");
      setMessage(started?.error ?? tr("Impossible de lancer la mise à jour."));
      return;
    }
    const outcome = await followAutoSetupJob<Result>(started.jobId, {
      onStep: setStep,
      isCancelled: () => cancelled.current,
    });
    if (cancelled.current || outcome.kind === "cancelled") return;
    if (outcome.kind !== "done") {
      setPhase("error");
      setMessage(outcome.kind === "lost" ? JOB_LOST_MESSAGE : JOB_STALE_MESSAGE);
      return;
    }
    if (outcome.result?.error) {
      setPhase("error");
      setMessage(outcome.result.error);
      return;
    }
    setPhase("done");
    const changes = outcome.result?.changes ?? [];
    setMessage(changes.length ? tr("Confirmé sur le routeur : {0}.", [changes.join(", ")]) : tr("Le routeur était déjà à jour : rien à changer."));
  }

  useDismiss(true, () => {
    if (!busy) onClose();
  });
  const fwPending = !!state?.firmwareTarget && state.firmware !== state.firmwareTarget;
  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-deep/55 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ros-update-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="mx-auto my-6 w-full max-w-lg overflow-hidden rounded-xl border border-line bg-paper shadow-modal">
        <header className="flex items-start gap-3 border-b border-line-soft px-5 py-4 sm:px-6">
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-deep">
            <RefreshCw className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="ros-update-title" className="text-base font-bold leading-snug text-ink">
              {tr("Mettre à jour RouterOS, firmware et paquets")}
            </h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">{tr("Routeur : ")}{routerName}</p>
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={tr("Fermer")}
            className="rounded-full p-1.5 text-ink-soft transition hover:bg-clay hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          {phase === "loading" && (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-clay px-3 py-2 text-sm font-medium text-ink">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {tr("Recherche des mises à jour sur le routeur…")}
            </p>
          )}

          {state?.needsAdmin && (
            <>
              <p className="text-sm leading-6 text-ink">
                <strong className="font-semibold">{tr("Une autorisation à donner, une seule fois.")}</strong>{tr(" SafeLinkHub n'a pas le droit de mettre ce routeur à jour. Entrez son compte administrateur, celui de WinBox : la mise à jour s'ouvre ensuite ici même.")}
              </p>
              <RouterAdminForm busy={granting} submitLabel={tr("Autoriser")} onSubmit={grant} />
              {grantError && (
                <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
                  {tr(grantError)}
                </p>
              )}
              <details className="text-sm text-ink-soft">
                <summary className="cursor-pointer font-medium text-ink">{tr("Ou passer la commande dans WinBox")}</summary>
                <p className="mb-2 mt-2 leading-6">
                  {tr("Connecté en administrateur, ouvrez New Terminal, collez cette ligne, puis revérifiez.")}
                </p>
                {state.adminCommand && <CopyValue value={state.adminCommand} />}
                <button
                  type="button"
                  onClick={() => grant()}
                  disabled={busy}
                  className="btn btn-sm btn-secondary mt-3"
                >
                  {tr("Revérifier")}
                </button>
              </details>
            </>
          )}

          {state && !state.needsAdmin && (
            <>
              <p className="text-sm leading-6 text-ink-soft">
                {tr("Le routeur télécharge par son WAN puis redémarre seul, une ou deux fois : le Wi-Fi est coupé quelques minutes. Chaque étape est vérifiée sur le routeur avant la suivante.")}
              </p>
              <label className="flex items-start gap-3 rounded-lg border border-line p-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={routeros}
                  onChange={(e) => setRouteros(e.target.checked)}
                  disabled={busy || phase === "done"}
                />
                <span className="text-sm text-ink">
                  <strong className="font-semibold">RouterOS {state.version}</strong>
                  {state.latest && !state.version.startsWith(state.latest) ? (
                    <> → {state.latest}{tr(" disponible")}{state.channel ? ` (canal ${state.channel})` : ""}</>
                  ) : state.latest ? (
                    <>{tr(" : à jour")}</>
                  ) : (
                    <>{tr(" : dernière version inconnue")}</>
                  )}
                  {state.note && <span className="mt-1 block text-xs text-warn">{tr(state.note)}</span>}
                </span>
              </label>
              <p className="text-sm text-ink-soft">
                {tr("Firmware RouterBOARD :")}{" "}
                {state.firmware ? (
                  fwPending ? (
                    <>
                      {state.firmware} → {state.firmwareTarget}{tr(", appliqué automatiquement.")}
                    </>
                  ) : (
                    <>{state.firmware}{tr(", à jour (il suit RouterOS après sa mise à jour).")}</>
                  )
                ) : (
                  tr("aucun (CHR ou x86).")
                )}
              </p>
              <fieldset disabled={busy || phase === "done"}>
                <legend className="text-xs font-bold uppercase tracking-[0.13em] text-ink-soft">{tr("Paquets")}</legend>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {state.packages.map((p) => (
                    <label key={p.name} className="flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={selected.has(p.name)}
                        disabled={p.name === "routeros"}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(p.name);
                          else next.delete(p.name);
                          setSelected(next);
                        }}
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-soft">{tr("Coché = installé ; décoché = désinstallé.")}</p>
              </fieldset>
            </>
          )}

          {phase === "running" && (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-clay px-3 py-2 text-sm font-medium text-ink">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {tr(STEP_LABEL[step] ?? "Opération en cours…")}
            </p>
          )}
          {phase === "done" && message && (
            <p role="status" className="flex items-start gap-2 rounded-lg bg-clay px-3 py-2 text-sm font-medium text-ok">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {tr(message)}
            </p>
          )}
          {phase === "error" && message && (
            <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
              {tr(message)}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-full border border-line px-4 py-2 text-sm font-bold text-ink-soft transition hover:bg-clay disabled:opacity-60"
            >
              {phase === "done" ? tr("Fermer") : tr("Annuler")}
            </button>
            {state && !state.needsAdmin && phase !== "done" && (
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full bg-slate-deep px-4 py-2 text-sm font-bold text-white transition hover:bg-brand hover:text-slate-deep disabled:cursor-not-allowed disabled:opacity-60"
              >
                {phase === "running" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {phase === "running" ? tr("Mise à jour…") : tr("Lancer la mise à jour")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
