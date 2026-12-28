"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircleQuestion } from "lucide-react";
import { accepterDemande, refuserDemande, ticketsPossibles, type DemandeClient } from "@/lib/portal/demande-actions";
import type { TicketPossible } from "@/lib/portal/ticket-bloque";
import { useTr } from "@/lib/i18n/phrases/client";

function Demande({ demande: d }: { demande: DemandeClient }) {
  const tr = useTr();
  const router = useRouter();
  const [tickets, setTickets] = useState<TicketPossible[] | null>(null);
  const [code, setCode] = useState(d.probable ?? d.typedCode ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const agir = (action: () => Promise<{ error: string } | object>, ensuite?: () => void) => {
    setErreur(null);
    startTransition(async () => {
      const r = await action().catch(() => ({ error: "Le routeur ne répond pas. Vérifiez qu'il est en ligne, puis réessayez." }));
      if ("error" in r) return setErreur(r.error);
      if (ensuite) return ensuite();
      router.refresh();
    });
  };

  return (
    <li className="py-4">
      <p className="text-sm text-ink">« {d.message} »</p>
      <p className="mt-1 text-xs text-ink-soft">
        {d.zone} · {d.createdAt.toLocaleString(tr.locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
        {d.phone && <> · <a href={`tel:${d.phone.replace(/\s/g, "")}`} className="underline">{d.phone}</a></>}
      </p>
      {d.appareil && <p className="mt-1 text-xs text-ink-soft">{tr("Son téléphone : {0}", [d.appareil])}</p>}
      {d.probable && (
        <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-sm text-ink">
          {tr("Ticket probable : {0}. Il servait sur le même modèle de téléphone, qui n'est plus sur ce Wi-Fi. Vérifiez avec le client avant de le rendre.", [d.probable])}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="text-xs font-medium text-ink">
          {tr("Code du ticket à rendre")}
          <input value={code} onChange={(e) => setCode(e.target.value)} disabled={pending} maxLength={32} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field mt-1 w-full font-mono sm:w-48" />
        </label>
        <button type="button" disabled={pending || !code.trim()} onClick={() => agir(() => accepterDemande(d.id, code))} className="btn btn-md btn-primary">
          {tr("Rendre ce ticket")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            agir(async () => {
              const r = await ticketsPossibles(d.id);
              if ("tickets" in r) setTickets(r.tickets);
              return r;
            }, () => {})
          }
          className="btn btn-md btn-outline"
        >
          {tr("Chercher son ticket")}
        </button>
        <button type="button" disabled={pending} onClick={() => agir(() => refuserDemande(d.id))} className="btn btn-md btn-outline text-err">
          {tr("Refuser")}
        </button>
        {pending && <Loader2 aria-label={tr("Lecture du routeur…")} className="h-5 w-5 animate-spin self-center text-ink-soft" />}
      </div>
      {erreur && <p role="alert" className="mt-2 text-sm text-err">{tr(erreur)}</p>}
      {tickets && (
        <div className="mt-3">
          <p className="text-xs text-ink-soft">
            {tickets.length
              ? tr("Tickets encore bons dont le téléphone n'est plus sur ce Wi-Fi. Touchez celui que vous reconnaissez.")
              : tr("Aucun ticket encore bon sans son téléphone. Si le sien n'a jamais servi, tapez son code.")}
          </p>
          <ul role="list" className="mt-2 grid max-h-64 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {tickets.map((t) => (
              <li key={t.code}>
                <button type="button" disabled={pending} aria-pressed={code === t.code} onClick={() => setCode(t.code)} className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${code === t.code ? "border-ink bg-brand/20" : "border-line hover:bg-clay"}`}>
                  <span className="font-mono font-semibold text-ink">{t.code}</span> <span className="text-ink">{t.forfait}</span>
                  <span className="block text-xs text-ink-soft">{tr("Première connexion : {0}", [t.depuis])}</span>
                  {t.appareil && <span className={`block text-xs ${t.memeModele ? "font-semibold text-ink" : "text-ink-soft"}`}>{t.memeModele ? tr("Même modèle : {0}", [t.appareil]) : t.appareil}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/** Clients qui ont perdu leur ticket, ou le voient refusé, sans preuve pour Noura. */
export default function TicketRequests({ demandes }: { demandes: DemandeClient[] }) {
  const tr = useTr();
  if (demandes.length === 0) return null;
  return (
    <section aria-labelledby="demandes-titre" className="rounded-2xl border border-line bg-paper px-4 pt-4 md:px-5">
      <h2 id="demandes-titre" className="flex items-center gap-2 text-base font-semibold text-ink">
        <MessageCircleQuestion aria-hidden="true" className="h-5 w-5 text-ink-soft" />
        {tr("Demandes de clients")} <span className="tabular-nums text-ink-soft">{demandes.length}</span>
      </h2>
      <p className="mt-1 max-w-prose text-sm text-ink-soft">
        {tr("Ces clients attendent sur le portail captif. Rendez un ticket seulement si vous reconnaissez la personne : l'appareil qui l'utilisait sera déconnecté.")}
      </p>
      <ul role="list" className="mt-1 divide-y divide-line-soft">
        {demandes.map((d) => <Demande key={d.id} demande={d} />)}
      </ul>
    </section>
  );
}
