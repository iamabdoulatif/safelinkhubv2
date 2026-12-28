"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { importRouterPlans } from "@/lib/packages/actions";
import { useTr } from "@/lib/i18n/phrases/client";

/** Reprend sur le portail les forfaits créés directement dans MikHmon. */
export default function ImportPlansCard({ routers }: { routers: { id: string; name: string }[] }) {
  const tr = useTr();
  const router = useRouter();
  const [routerId, setRouterId] = useState(routers.length === 1 ? routers[0].id : "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function reprendre() {
    setMsg(null);
    startTransition(async () => {
      const r = await importRouterPlans(routerId).catch(() => ({
        error: "Le routeur ne répond pas. Vérifiez qu'il est en ligne, puis réessayez.",
      }));
      if ("error" in r) return setMsg({ ok: false, text: tr(r.error) });
      setMsg({
        ok: true,
        text: r.names.length
          ? tr("Ajoutés au portail : {0}.", [r.names.join(", ")])
          : tr("Rien à ajouter : les forfaits avec un prix sont déjà tous ici."),
      });
      router.refresh();
    });
  }

  return (
    <section className="mt-6 rounded-xl border border-line bg-paper p-4 sm:p-6">
      <div className="flex items-start gap-2.5">
        <Download aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
        <div>
          <h2 className="font-display text-lg font-bold text-ink">{tr("Forfaits créés dans MikHmon")}</h2>
          <p className="mt-1 max-w-prose text-sm leading-6 text-ink-soft">
            {tr("Un forfait MikHmon manque sur le portail captif ? Choisissez le routeur pour l'ajouter. Il est mis en vente tout de suite : désactivez ensuite ceux que vous ne vendez pas en ligne.")}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          aria-label={tr("Routeur")}
          value={routerId}
          onChange={(e) => {
            setRouterId(e.target.value);
            setMsg(null);
          }}
          disabled={pending}
          className="field w-full sm:w-72"
        >
          <option value="" disabled>
            {tr("Choisir le routeur")}
          </option>
          {routers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={reprendre}
          disabled={pending || !routerId}
          className="btn btn-md btn-outline inline-flex items-center justify-center gap-1.5"
        >
          {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {pending ? tr("Lecture du routeur…") : tr("Ajouter les forfaits manquants")}
        </button>
      </div>
      <p aria-live="polite" className={`text-sm ${msg ? "mt-3" : ""} ${msg?.ok ? "text-ok" : "text-err"}`}>
        {msg?.text}
      </p>
    </section>
  );
}
