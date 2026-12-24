"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, Loader2, Pencil, RefreshCw, Wrench } from "lucide-react";
import { refreshRouterStats, speedTestRouter } from "@/lib/mikrotik/actions";
import { openRouterTab } from "./RouterDetailTabs";

/**
 * Barre d'actions de la fiche routeur : une action primaire (« Tester le
 * débit », la question du quotidien, qui ne casse rien), deux secondaires, et
 * la fraîcheur de la synchro avec son bouton. L'entretien et tout ce qui
 * détruit vivent dans l'onglet Santé, loin des gestes bénins.
 */
const BTN =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-deep disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY = `${BTN} bg-ink text-paper hover:bg-slate-deep`;
const SECONDARY = `${BTN} border border-line bg-paper text-ink hover:border-ink`;

type Notice = { kind: "ok" | "err"; text: string } | null;

export default function HeaderActions({
  routerId,
  syncedLabel,
  stale,
}: {
  routerId: string;
  /** « il y a 13 min » — la fraîcheur que « Actualiser » rafraîchit. */
  syncedLabel: string;
  /** Synchro trop ancienne pour se fier aux compteurs. */
  stale: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<"refresh" | "speed" | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  function run(key: "refresh" | "speed", task: () => Promise<{ error?: string | null; summary?: string } | undefined | null>, okText: string) {
    setNotice(null);
    setRunning(key);
    start(async () => {
      try {
        const res = await task();
        setNotice(res?.error ? { kind: "err", text: res.error } : { kind: "ok", text: res?.summary ?? okText });
      } catch {
        setNotice({ kind: "err", text: "L’opération a échoué. Réessayez." });
      }
      setRunning(null);
      router.refresh();
    });
  }

  return (
    <div className="flex w-full flex-col gap-2 xl:w-auto xl:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => run("refresh", () => refreshRouterStats(routerId), "Compteurs actualisés.")}
          aria-label={`Actualiser les compteurs (synchro ${syncedLabel})`}
          className={`mr-auto inline-flex h-10 items-center gap-2 rounded-full px-2 text-xs transition-colors hover:text-ink xl:mr-1 ${stale ? "font-semibold text-warn" : "text-ink-soft"}`}
        >
          <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${running === "refresh" ? "animate-spin motion-reduce:animate-none" : ""}`} />
          <span aria-live="polite">Synchro {syncedLabel}</span>
        </button>

        <Link href="/admin/settings/router-setup" className={SECONDARY} aria-label="Modifier le routeur">
          <Pencil aria-hidden="true" className="h-4 w-4" />
          <span className="hidden sm:inline">Modifier</span>
        </Link>

        <button type="button" onClick={() => openRouterTab("diagnostic")} className={`${SECONDARY} flex-1 sm:flex-none`}>
          <Wrench aria-hidden="true" className="h-4 w-4" />
          Maintenance
        </button>

        <button
          type="button"
          disabled={pending}
          title="Mesure le débit descendant réel du WAN (téléchargement de test ~40 Mo, jusqu'à 1 min)"
          onClick={() => run("speed", () => speedTestRouter(routerId), "Test de débit terminé.")}
          className={`${PRIMARY} flex-1 sm:flex-none`}
        >
          {running === "speed" ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Activity aria-hidden="true" className="h-4 w-4" />
          )}
          {running === "speed" ? "Test en cours…" : "Tester le débit"}
        </button>
      </div>

      {notice && (
        <p
          role={notice.kind === "err" ? "alert" : "status"}
          className={`max-w-xl text-xs font-medium xl:text-right ${notice.kind === "err" ? "text-err" : "text-ok"}`}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}
