"use client";

import { CircleCheck, DatabaseBackup, Download, Loader2 } from "lucide-react";
import Button from "@/components/ui/Button";
import { plainError, type AssistantRouter } from "@/lib/atelier/assistant";
import { useRouterBackup } from "@/lib/mikrotik/use-router-backup";
import { StepTitle } from "./StepFrame";
import { useTr } from "@/lib/i18n/phrases/client";

const DAY = 86_400_000;

/** Une copie de moins d'un jour suffit ; sinon, refaire ou continuer en le sachant. */
export const isFresh = (at: number | null, now: number) => at !== null && now - at < DAY;

export default function BackupStep({
  router,
  now,
  backupAt,
  skipped,
  onDone,
  onSkip,
}: {
  router: AssistantRouter;
  now: number;
  backupAt: number | null;
  skipped: boolean;
  onDone: (at: number) => void;
  onSkip: (skip: boolean) => void;
}) {
  const tr = useTr();
  const { running, error, save } = useRouterBackup(router.id, onDone);
  const fresh = isFresh(backupAt, now);
  return (
    <>
      <StepTitle title={tr("Copier {0} avant d’y toucher", [router.name])}>
        {tr("L’installation ne remet pas le routeur à zéro : vos tickets restent dessus. La copie permet de revenir en arrière, sur ce routeur ou sur un autre.")}
      </StepTitle>

      <div className={`flex flex-wrap items-center gap-4 rounded-xl p-5 ${fresh ? "bg-ok-soft" : "bg-clay"}`}>
        {fresh ? <CircleCheck aria-hidden="true" className="h-6 w-6 text-ok" /> : <DatabaseBackup aria-hidden="true" className="h-6 w-6 text-ink-soft" />}
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-semibold text-ink">{fresh ? tr("Copie récente enregistrée") : backupAt ? tr("La dernière copie a plus d’un jour") : tr("Aucune copie de ce routeur")}</p>
          <p className="mt-0.5 text-sm text-ink-soft">
            {running
              ? tr("Lecture du routeur en cours. Comptez jusqu’à deux minutes s’il a beaucoup de tickets.")
              : backupAt
                ? new Intl.DateTimeFormat(tr.locale, { dateStyle: "long", timeStyle: "short" }).format(backupAt)
                : tr("Sans copie, un retour en arrière se fait à la main.")}
          </p>
        </div>
        <Button variant={fresh ? "outline" : "primary"} disabled={running} aria-busy={running} onClick={save}>
          {running && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {running ? tr("Copie en cours") : fresh ? tr("Refaire une copie") : tr("Copier maintenant")}
        </Button>
      </div>
      {backupAt && !running && (
        <p className="mt-3 text-sm text-ink-soft">
          <a href={`/admin/router/backups/fichier?router=${router.id}`} download className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink underline">
            <Download aria-hidden="true" className="h-4 w-4" />
            {tr("Télécharger la copie")}
          </a>{" "}
          {tr("Le fichier contient les codes de vos tickets : gardez-le pour vous.")}
        </p>
      )}
      <div aria-live="polite">
        {error !== null && <p role="alert" className="mt-4 rounded-xl bg-err-soft p-4 text-sm text-err">{plainError(error || null)}</p>}
      </div>

      {!fresh && !running && (
        <label className="mt-5 flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
          <input type="checkbox" checked={skipped} onChange={(e) => onSkip(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--err)]" />
          <span>{tr("Continuer sans copie. Je sais que les réglages actuels ne pourront pas être remis automatiquement.")}</span>
        </label>
      )}
    </>
  );
}
