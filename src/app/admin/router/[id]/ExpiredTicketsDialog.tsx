"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CalendarX, Loader2, X } from "lucide-react";
import { listRouterExpiredTickets, purgeRouterExpiredTickets } from "@/lib/mikrotik/actions";
import type { ExpiredPreview } from "@/lib/mikrotik/expired-tickets";
import Button from "@/components/ui/Button";
import { useTr } from "@/lib/i18n/phrases/client";

/** Les tickets expirés encore sur le routeur, lus en direct. Rien n'est supprimé ici. */
export function ExpiredTicketsList({ routerId, onLu }: { routerId: string; onLu?: (vu: ExpiredPreview) => void }) {
  const tr = useTr();
  const [vu, setVu] = useState<ExpiredPreview | { error: string } | null>(null);
  const lu = useRef(onLu);
  useEffect(() => {
    let la = true;
    listRouterExpiredTickets(routerId)
      .catch(() => ({ error: "Le routeur n'a pas rendu la liste. Réessayez." }))
      .then((r) => {
        if (!la) return;
        setVu(r);
        if (!("error" in r)) lu.current?.(r);
      });
    return () => {
      la = false;
    };
  }, [routerId]);

  if (!vu) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-ink">
        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        {tr("Lecture des tickets sur le routeur…")}
      </p>
    );
  }
  if ("error" in vu) return <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-ink">{tr(vu.error)}</p>;
  if (vu.total === 0) return <p className="text-sm text-ink">{tr("Aucun ticket expiré sur ce routeur : rien à supprimer.")}</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-ink">
        {tr("{0} ticket(s) expiré(s)", [vu.total])}
        {vu.connectes > 0 && <span className="block font-normal text-ink-soft">{tr("Dont {0} encore connecté(s) : la suppression les coupe.", [vu.connectes])}</span>}
      </p>
      <div tabIndex={0} role="region" aria-label={tr("Tickets expirés")} className="max-h-72 overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-clay text-[13px] text-ink-soft">
            <tr>
              <th className="px-3 py-2 font-medium">{tr("Ticket")}</th>
              <th className="px-3 py-2 font-medium">{tr("Forfait")}</th>
              <th className="px-3 py-2 font-medium">{tr("Expiré le")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {vu.tickets.map((t) => (
              <tr key={t.nom}>
                <td className="min-w-28 px-3 py-2 font-mono text-[13px] text-ink [overflow-wrap:anywhere]">
                  {t.nom}
                  {t.connecte && <span className="block font-sans text-xs text-ink-soft">{tr("Connecté")}</span>}
                </td>
                <td className="px-3 py-2 text-ink-soft [overflow-wrap:anywhere]">{t.forfait}</td>
                <td className="px-3 py-2 tabular-nums text-ink-soft">
                  {new Date(t.fin).toLocaleString(tr.locale, { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {vu.total > vu.tickets.length && <p className="text-[13px] text-ink-soft">{tr("Les {0} plus anciens sont affichés.", [vu.tickets.length])}</p>}
    </div>
  );
}

/** L'aperçu, puis la suppression : on voit la liste avant de pouvoir l'effacer. */
export default function ExpiredTicketsDialog({ routerId, routerName, onClose, onDone }: { routerId: string; routerName: string; onClose: () => void; onDone: (text: string) => void }) {
  const tr = useTr();
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fenetre = useRef<HTMLDialogElement>(null);
  useEffect(() => fenetre.current?.showModal(), []);

  function supprimer() {
    setError(null);
    start(async () => {
      const res: { error?: string; summary?: string } = await purgeRouterExpiredTickets(routerId).catch(() => ({ error: "Réponse perdue. Rouvrez la liste pour voir ce qui reste." }));
      if (res.error) return setError(res.error);
      onDone(res.summary ?? "");
    });
  }

  return (
    <dialog
      ref={fenetre}
      aria-labelledby="expires-titre"
      onCancel={(e) => pending && e.preventDefault()}
      onClose={onClose}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-xl border border-line bg-paper p-0 text-ink shadow-modal backdrop:bg-slate-deep/55"
    >
      <header className="flex items-start gap-3 border-b border-line-soft px-5 py-4 sm:px-6">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-deep">
          <CalendarX aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="expires-titre" className="text-base font-bold leading-snug">{tr("Tickets expirés")}</h2>
          <p className="mt-1 text-sm text-ink-soft">{tr("Routeur : ")}{routerName}</p>
        </div>
        <button type="button" onClick={() => fenetre.current?.close()} disabled={pending} aria-label={tr("Fermer")} className="grid h-11 w-11 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink disabled:opacity-50">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <ExpiredTicketsList routerId={routerId} onLu={(vu) => setTotal(vu.total)} />
        {total > 0 && <p className="text-[13px] leading-5 text-ink-soft">{tr("Les tickets en stock et l'historique des ventes restent. La liste est relue sur le routeur au moment de supprimer.")}</p>}
        {error && <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm">{tr(error)}</p>}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft bg-clay/50 px-5 py-3 sm:px-6">
        <Button variant="outline" onClick={() => fenetre.current?.close()} disabled={pending}>{tr("Fermer")}</Button>
        {total > 0 && (
          <Button variant="destructive" onClick={supprimer} disabled={pending} aria-busy={pending}>
            {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {tr("Supprimer {0} ticket(s)", [total])}
          </Button>
        )}
      </footer>
    </dialog>
  );
}
