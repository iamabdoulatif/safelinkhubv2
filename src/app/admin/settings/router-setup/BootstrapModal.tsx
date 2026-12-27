"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Copy, Terminal, X } from "lucide-react";
import { useTr } from "@/lib/i18n/phrases/client";

async function checkBootstrapInstalled(bridgeId: string) {
  try {
    const res = await fetch(`/api/admin/bridges/${bridgeId}/bootstrap-status`, {
      cache: "no-store",
    });
    return (await res.json()) as { installed?: boolean; error?: string };
  } catch {
    return { installed: false };
  }
}

export default function BootstrapModal({
  command,
  bridgeId,
  onClose,
}: {
  command: string;
  bridgeId: string;
  onClose: () => void;
}) {
  const tr = useTr();
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [stillWaiting, setStillWaiting] = useState(false);
  const pollCount = useRef(0);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    pollCount.current = 0;
    let cancelled = false;

    const interval = setInterval(async () => {
      pollCount.current += 1;
      const result = await checkBootstrapInstalled(bridgeId);
      if (cancelled) return;
      if (result?.installed) {
        setInstalled(true);
        clearInterval(interval);
      } else if (pollCount.current >= 60) {
        clearInterval(interval);
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [bridgeId]);

  useEffect(() => {
    if (!installed) return;
    const timeout = setTimeout(onClose, 2000);
    return () => clearTimeout(timeout);
  }, [installed, onClose]);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        const active = document.activeElement;
        if (active instanceof HTMLSelectElement) return;
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function copyCommand() {
    navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRanIt() {
    setChecking(true);
    setStillWaiting(false);
    const result = await checkBootstrapInstalled(bridgeId);
    setChecking(false);
    if (result?.installed) {
      setInstalled(true);
    } else {
      setStillWaiting(true);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-xl bg-paper p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bootstrap-title"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-clay text-ok">
              <Terminal className="h-4 w-4" />
            </span>
            <h2 id="bootstrap-title" className="text-base font-semibold text-ink">
              {tr("Installation du service requise")}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label={tr("Fermer")}
            onClick={onClose}
          >
            <X className="h-5 w-5 text-ink-soft" />
          </button>
        </div>

        {installed ? (
          <>
            <div className="mt-4 rounded-lg bg-clay px-4 py-3 text-sm text-ok" aria-live="polite">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {tr("Service installé avec succès sur le routeur. Le portail captif est prêt.")}
              </span>
            </div>
            <p className="mt-2 text-xs text-ink-soft">{tr("Fermeture automatique...")}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="btn btn-md btn-secondary"
              >
                {tr("Continuer")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              {tr("Votre bridge hotspot est déployé. Maintenant, copiez et exécutez cette commande dans le terminal MikroTik pour installer le portail captif.")}
            </p>

            <div className="relative mt-3">
              <pre className="code-block p-3 pr-10 text-xs">
                {command}
              </pre>
              <button
                type="button"
                onClick={copyCommand}
                className="absolute right-2 top-2 rounded-lg bg-slate-deep-line p-1.5 text-white hover:bg-slate-deep-line"
                title={tr("Copier la commande")}
                aria-label={tr("Copier la commande")}
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={copyCommand}
              className="btn btn-md btn-outline mt-3 flex w-full items-center justify-center gap-2"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />{tr(" Copié dans le presse-papiers")}
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />{tr(" Copier la commande")}
                </>
              )}
            </button>

            <p className="mt-3 rounded-lg bg-clay px-3 py-2 text-xs text-ink">
              {tr("Ce script ajoute les règles de portail captif (walled garden) et confirme l'installation auprès de SafeLinkHub.")}
            </p>

            {stillWaiting && (
              <div className="mt-3" aria-live="polite">
                <p className="text-xs text-warn">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {tr("Toujours en attente. Vérifiez que la commande s'est bien exécutée sur le routeur.")}
                  </span>
                </p>
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn btn-md btn-outline"
              >
                {tr("Fermer")}
              </button>
              <button
                type="button"
                onClick={handleRanIt}
                disabled={checking}
                className="btn btn-md btn-secondary"
              >
                {checking ? tr("Vérification...") : tr("J'ai exécuté la commande")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
