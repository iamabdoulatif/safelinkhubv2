"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, Loader2, ReceiptText, X } from "lucide-react";
import { previewAccountingRepair, startAccountingRepair, type AccountingPreview } from "@/lib/mikrotik/accounting-repair-actions";
import { getRestoreJob } from "@/lib/mikrotik/backup-actions";
import type { RepairReport } from "@/lib/mikrotik/hotspot-accounting-repair";
import Button from "@/components/ui/Button";
import { useTr } from "@/lib/i18n/phrases/client";

type Etat = AccountingPreview["tickets"][number]["etat"];

/** Diagnostic, simulation, accord, puis réparation. Rien n'est écrit avant l'accord. */
export default function AccountingRepairDialog({ routerId, routerName, onClose }: { routerId: string; routerName: string; onClose: () => void }) {
  const tr = useTr();
  const [vu, setVu] = useState<AccountingPreview | null>(null);
  const [ventes, setVentes] = useState(false);
  const [accord, setAccord] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [bilan, setBilan] = useState<RepairReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fenetre = useRef<HTMLDialogElement>(null);
  useEffect(() => fenetre.current?.showModal(), []);

  useEffect(() => {
    let la = true;
    previewAccountingRepair(routerId)
      .catch(() => ({ error: "Le routeur n'a pas rendu la liste. Réessayez." }))
      .then((r) => {
        if (!la) return;
        if ("error" in r) setError(r.error);
        else setVu(r);
      });
    return () => {
      la = false;
    };
  }, [routerId]);

  useEffect(() => {
    if (!jobId) return;
    let timer: ReturnType<typeof setTimeout>;
    let la = true;
    const fin = (message: string | null) => {
      setJobId(null);
      setPending(false);
      setError(message);
    };
    const suivre = async () => {
      const job = await getRestoreJob(jobId).catch(() => null);
      if (!la) return;
      // Coupure passagère : la réparation continue sur le serveur.
      if (!job || (job.status === "running" && !job.stale)) {
        timer = setTimeout(suivre, 2000);
        return;
      }
      if (!job.status) return fin(job.error ?? "Réponse perdue. Rouvrez cette fenêtre pour voir ce qui reste.");
      if (job.stale) return fin("Réparation interrompue. Relancez : ce qui est déjà fait ne sera pas refait.");
      setBilan((job.progress as { accounting?: RepairReport | null } | null)?.accounting ?? null);
      fin(job.error ?? null);
    };
    void suivre();
    return () => {
      la = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  async function appliquer() {
    setError(null);
    setPending(true);
    const res = await startAccountingRepair(routerId, ventes).catch(() => ({ error: "Réponse perdue. Rouvrez cette fenêtre pour voir ce qui reste." }));
    if ("error" in res) {
      setPending(false);
      return setError(res.error);
    }
    setJobId(res.jobId);
  }

  const libelle: Record<Etat, string> = { expired: tr("À couper"), running: tr("Encore valide"), uncertain: tr("Incertain, laissé actif") };
  const nombre = (etat: Etat) => vu?.tickets.filter((t) => t.etat === etat).length ?? 0;

  function telecharger() {
    if (!vu) return;
    const lignes = [
      [tr("Ticket"), tr("Forfait"), tr("Prix"), tr("En service au plus tard le"), tr("Fin"), tr("État"), tr("Vente déjà inscrite")],
      ...vu.tickets.map((t) => [t.nom, t.forfait, t.prix, t.debut.slice(0, 19).replace("T", " "), t.fin.slice(0, 19).replace("T", " "), libelle[t.etat], t.vendu ? tr("Oui") : tr("Non")]),
    ];
    // Une cellule qui commence par = + - @ serait exécutée par le tableur.
    const cellule = (v: string | number) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob(["\ufeff" + lignes.map((l) => l.map(cellule).join(";")).join("\r\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "expiration-et-ventes.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const rien = vu !== null && vu.forfaits.length === 0 && vu.tickets.length === 0;
  const chiffres: [string, string | number][] = vu
    ? [
        [tr("Forfaits au script refusé"), vu.forfaits.length],
        [tr("Tickets à durée"), vu.total],
        [tr("Jamais utilisés, laissés tels quels"), vu.neufs],
        [tr("Finis mais encore actifs, à couper"), nombre("expired")],
        [tr("Encore valides, à dater"), nombre("running")],
        [tr("Incertains, datés en faveur du client"), nombre("uncertain")],
        [tr("Ventes manquantes"), `${vu.ventes} · ${vu.montant.toLocaleString(tr.locale)} F`],
      ]
    : [];

  return (
    <dialog
      ref={fenetre}
      aria-labelledby="compta-titre"
      onCancel={(e) => pending && e.preventDefault()}
      onClose={onClose}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-xl border border-line bg-paper p-0 text-ink shadow-modal backdrop:bg-slate-deep/55"
    >
      <header className="flex items-start gap-3 border-b border-line-soft px-5 py-4 sm:px-6">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-deep">
          <ReceiptText aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="compta-titre" className="text-base font-bold leading-snug">{tr("Réparer l’expiration et les ventes")}</h2>
          <p className="mt-1 text-sm text-ink-soft">{tr("Routeur : ")}{routerName}</p>
        </div>
        <button type="button" onClick={() => fenetre.current?.close()} disabled={pending} aria-label={tr("Fermer")} className="grid h-11 w-11 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink disabled:opacity-50">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>

      <div className="max-h-[65vh] space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
        {!vu && !error && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            {tr("Lecture des tickets sur le routeur…")}
          </p>
        )}
        {rien && !bilan && <p className="text-sm">{tr("Rien à réparer : les scripts sont acceptés et chaque ticket utilisé a sa date de fin.")}</p>}

        {vu && !rien && !bilan && (
          <>
            <dl className="divide-y divide-line-soft rounded-lg border border-line text-sm">
              {chiffres.map(([label, valeur]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 px-3 py-2">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{valeur}</dd>
                </div>
              ))}
            </dl>
            {vu.forfaits.some((f) => !f.reparable) && (
              <p className="rounded-lg bg-err-soft px-3 py-2 text-sm">
                {tr("À reprendre à la main, prix ou durée non reconnus : ")}
                {vu.forfaits.filter((f) => !f.reparable).map((f) => f.nom).join(", ")}
              </p>
            )}
            <button type="button" onClick={telecharger} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4">
              <Download aria-hidden="true" className="h-4 w-4" />
              {tr("Télécharger la liste des tickets")}
            </button>
            {vu.ventes > 0 && (
              <label className="flex items-start gap-3 text-sm leading-5">
                <input type="checkbox" checked={ventes} disabled={pending} onChange={(e) => setVentes(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
                <span>{tr("Ces tickets ont été payés : inscrire {0} vente(s), {1} F, au prix écrit dans chaque forfait. Sans cette case, elles ne pourront plus être retrouvées ici.", [vu.ventes, vu.montant.toLocaleString(tr.locale)])}</span>
              </label>
            )}
            <label className="flex items-start gap-3 text-sm leading-5">
              <input type="checkbox" checked={accord} disabled={pending} onChange={(e) => setAccord(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
              <span>{tr("J’accepte que les tickets finis soient coupés. Ils sont désactivés, pas supprimés.")}</span>
            </label>
            <p className="text-[13px] leading-5 text-ink-soft">{tr("Une sauvegarde est prise avant. La liste est relue au départ : les chiffres peuvent bouger un peu.")}</p>
          </>
        )}

        {pending && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            {tr("Sauvegarde puis réparation. Cela peut prendre quelques minutes.")}
          </p>
        )}
        {bilan && (
          <div role="status" className="space-y-2 text-sm">
            <p className="font-semibold">{tr("{0} forfait(s) réparé(s), {1} ticket(s) coupé(s), {2} ticket(s) daté(s), {3} vente(s) inscrite(s).", [bilan.profiles, bilan.closed, bilan.dated, bilan.sales])}</p>
            {bilan.failed.length > 0 && <p className="rounded-lg bg-err-soft px-3 py-2">{tr("{0} écriture(s) refusée(s) : {1}", [bilan.failed.length, bilan.failed[0]])}</p>}
            <Link href="/admin/router/backups" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{tr("Revenir en arrière avec la sauvegarde")}</Link>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm">{tr(error)}</p>}
      </div>

      <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft bg-clay/50 px-5 py-3 sm:px-6">
        <Button variant="outline" onClick={() => fenetre.current?.close()} disabled={pending}>{tr("Fermer")}</Button>
        {vu && !rien && !bilan && (
          <Button onClick={appliquer} disabled={pending || !accord} aria-busy={pending}>
            {tr("Sauvegarder et réparer")}
          </Button>
        )}
      </footer>
    </dialog>
  );
}
