import { Check, Clock, Loader2, RotateCcw, Save, TriangleAlert, Archive, type LucideIcon } from "lucide-react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import RouterThumb from "@/components/RouterThumb";
import { copyDate, hardwareLabel, plural, type CoverageState, type FleetRow } from "./backup-fleet";

export type RowNote = { kind: "ok" | "err"; text: string };

const STATES: Record<CoverageState, { tone: BadgeTone; label: string; icon: LucideIcon }> = {
  fresh: { tone: "ok", label: "À jour", icon: Check },
  late: { tone: "warn", label: "En retard", icon: Clock },
  none: { tone: "err", label: "Aucune copie", icon: TriangleAlert },
  retired: { tone: "neutral", label: "Retiré", icon: Archive },
};

/**
 * Un routeur et sa dernière copie. Deux gestes, écrits en toutes lettres.
 * Le découpage suit la largeur de la LISTE (@container), pas celle de l'écran :
 * menu déplié, un ordinateur de 1024 px laisse la place d'une tablette.
 */
export default function BackupRow({
  row,
  today,
  saving,
  busy,
  note,
  onSave,
  onRestore,
}: {
  row: FleetRow;
  today: Date;
  saving: boolean;
  busy: boolean;
  note: RowNote | null;
  onSave: () => void;
  onRestore: () => void;
}) {
  const state = STATES[row.state];
  const last = row.copies[0];
  const urgent = row.state === "none" || row.state === "late";

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 p-4 @4xl:grid-cols-[minmax(0,1.2fr)_7.5rem_minmax(0,1fr)_auto] @4xl:gap-x-5 @4xl:px-5 @4xl:py-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <RouterThumb model={row.model} size={44} />
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-ink">{row.name}</h3>
          <p className="truncate text-[13px] text-ink-soft">
            {hardwareLabel(row.model, row.rosVersion)}
            {!row.online && row.routerId && " · hors ligne"}
          </p>
        </div>
      </div>

      <Badge tone={state.tone} icon={state.icon} className="justify-self-end self-start @4xl:self-center @4xl:justify-self-start">
        {state.label}
      </Badge>

      <p className="col-span-2 text-[13px] leading-5 text-ink-soft @lg:col-span-1">
        {last ? (
          <>
            <span className="block font-medium text-ink first-letter:uppercase">
              {copyDate(last.createdAt, today)}
              {row.copies.length > 1 && ` · ${plural(row.copies.length, "copie")}`}
            </span>
            <span className="tabular-nums">
              {plural(last.counts.hotspotUsers ?? 0, "ticket")} · {plural(last.counts.hotspotUserProfiles ?? 0, "profil")}
            </span>
          </>
        ) : (
          "En cas de panne, les tickets vendus seraient perdus."
        )}
      </p>

      <div className="col-span-2 flex gap-2 @lg:col-span-1 @lg:justify-end">
        {row.state === "retired" ? (
          <span aria-hidden="true" className="hidden w-[8.5rem] @4xl:block" />
        ) : (
          <button
            type="button"
            onClick={onSave}
            disabled={busy}
            aria-label={`Sauvegarder ${row.name} maintenant`}
            className={buttonClass({ variant: urgent ? "primary" : "outline", size: "sm", className: "flex-1 @lg:w-[8.5rem] @lg:flex-none" })}
          >
            {saving ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
            {saving ? "En cours…" : "Sauvegarder"}
          </button>
        )}
        {last ? (
          <button
            type="button"
            onClick={onRestore}
            aria-haspopup="dialog"
            aria-label={`Restaurer une copie de ${row.name}`}
            className={buttonClass({ variant: "outline", size: "sm", className: "flex-1 @lg:w-[7.5rem] @lg:flex-none" })}
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            Restaurer
          </button>
        ) : (
          // Les deux emplacements vides gardent les colonnes alignées.
          <span aria-hidden="true" className="hidden w-[7.5rem] @4xl:block" />
        )}
      </div>

      <div role="status" className="col-span-full empty:hidden">
        {note && (
          <p className={`rounded-lg px-3 py-2 text-sm text-ink ${note.kind === "ok" ? "bg-ok-soft" : "bg-err-soft"}`}>{note.text}</p>
        )}
      </div>
    </li>
  );
}
