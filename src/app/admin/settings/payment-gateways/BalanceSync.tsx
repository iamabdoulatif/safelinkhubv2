"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

const EVERY_MS = 60_000;

/**
 * Synchronisation des soldes avec les agrégateurs : les soldes de la page sont
 * lus en direct côté serveur ; rafraîchir la page serveur (router.refresh) les
 * relit tous, quelle que soit la passerelle. Toutes les minutes tant
 * que l'onglet est visible, ou à la demande.
 */
export default function BalanceSync({ syncedAt, sources }: { syncedAt: string; sources: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const sync = () => start(() => router.refresh());

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, EVERY_MS);
    return () => clearInterval(id);
  }, [router]);

  const at = new Date(syncedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
      <span aria-live="polite">Soldes lus sur {new Intl.ListFormat("fr").format(sources)} à {at} · actualisés chaque minute</span>
      <button type="button" onClick={sync} disabled={pending} className="btn btn-sm btn-ghost inline-flex items-center gap-1">
        <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Synchronisation…" : "Synchroniser"}
      </button>
    </p>
  );
}
