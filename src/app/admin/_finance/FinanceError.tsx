"use client";

import { useTransition } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw } from "lucide-react";
import { estErreurDeFragment } from "@/lib/ui/chunk-recovery";

// The admin layout sets lang. Keep the fallback independent of data fetching.
function Message({ fr, en }: { fr: string; en: string }) {
  return (
    <>
      <span className="[&:lang(en)]:hidden">{fr}</span>
      <span className="hidden [&:lang(en)]:inline">{en}</span>
    </>
  );
}

export default function FinanceError({ error, unstable_retry: retry }: { error: unknown; unstable_retry: () => void }) {
  const [pending, startTransition] = useTransition();
  // Laisser la reprise automatique des fragments manquants à la limite parente.
  if (estErreurDeFragment(error)) throw error;
  const digest = error && typeof error === "object" && "digest" in error ? error.digest : null;
  return (
    <section role="alert" className="rounded-2xl border border-line bg-paper p-6 text-center">
      <AlertCircle aria-hidden="true" className="mx-auto size-6 text-err" />
      <h1 className="mt-3 font-semibold">
        <Message fr="Impossible de charger les données" en="Unable to load data" />
      </h1>
      <p className="mt-1 text-sm text-ink-soft">
        <Message fr="Réessayez pour consulter les chiffres de cette période." en="Try again to see the figures for this period." />
      </p>
      {typeof digest === "string" && <p className="mt-2 font-mono text-xs text-ink-soft">{digest}</p>}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" disabled={pending} onClick={() => startTransition(retry)} className="btn btn-md btn-primary gap-2">
          <RefreshCw aria-hidden="true" className={`size-4 ${pending ? "motion-safe:animate-spin" : ""}`} />
          {pending ? <Message fr="Chargement…" en="Loading…" /> : <Message fr="Réessayer" en="Try again" />}
        </button>
        <Link href="/admin" className="btn btn-md btn-outline"><Message fr="Tableau de bord" en="Dashboard" /></Link>
      </div>
    </section>
  );
}
