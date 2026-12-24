"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, RotateCcw, ScanLine, Trash2 } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import Sheet from "@/components/ui/Sheet";
import RouterThumb from "@/components/RouterThumb";
import RestoreLive, { type LiveProgress, type LiveStatus } from "./RestoreLive";
import RestoreTopology from "./RestoreTopology";
import { buildTopologyChannels, sourceNode, targetNode, type PlanLike } from "./restore-topology-model";
import { copyDate, formatSize, hardwareLabel, plural, type Backup, type FleetRow, type RouterOption } from "./backup-fleet";
import type { RowNote } from "./BackupRow";

export type Report = {
  section: string;
  created: number;
  skipped: number;
  updated: number;
  removed?: number;
  failed: { name: string; error: string }[];
};
export type Plan = {
  identity: { from: string | null; to: string | null; willApply: boolean };
  wifi: { ssid: string | null; sourceApi: string | null; targetApi: string; radios: string[]; translated: boolean };
  ports: { source: number; target: number; delta: number };
  mikhmon: { sourceLabel: string | null; targetLabel: string };
  data: { tickets: number; profiles: number; walledGarden: number };
  /** Peut manquer sur un job lancé avant cette version. */
  hotspot?: { server: string | null; addressPool: string | null; validated: boolean };
  blockers: string[];
  adjustments: string[];
};
export type Outcome = {
  backupId: string;
  dryRun: boolean;
  outcome: "planned" | "done" | "failed";
  rows: Report[];
  plan: Plan | null;
};
export type Live = {
  backupId: string;
  targetRouterId: string;
  status: LiveStatus;
  progress: LiveProgress | null;
  startedAt: number;
};

const SECTION_LABELS: Record<string, string> = {
  purgeTarget: "Vidage du routeur cible",
  hotspotUsers: "Tickets",
  hotspotUserProfiles: "Profils",
  hotspotUserProfileLinks: "Liens ticket → profil",
  hotspotTargetBindings: "Liaisons serveur et pool des profils",
  hotspotRestoreVerification: "Vérification des tickets et profils",
  activeSessionHandover: "Reprise des sessions et des cookies",
  mikhmonSchedulers: "Expiration des tickets",
  mikhmonSales: "Recettes MikHmon",
  walledGarden: "Walled-garden",
  walledGardenIp: "Walled-garden IP",
};

const STATUS: Record<string, string> = { online: "", pending: " (à configurer)", installing: " (en installation)", replaced: " (remplacé)" };
/** Au-delà, la liste des dates repousserait le routeur cible hors de l'écran. */
const COPIES_SHOWN = 3;

function ReportLine({ report }: { report: Report }) {
  // Les zéros sont tus : « 0 déjà présent » n'apprend rien.
  const parts = [
    report.removed ? `${plural(report.removed, "retiré")} du routeur` : "",
    report.created ? plural(report.created, "créé") : "",
    report.skipped ? `déjà là : ${report.skipped}` : "",
    report.updated ? `${plural(report.updated, "réaligné")} sur la copie` : "",
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-[13px]">
      <span className="font-medium text-ink">{SECTION_LABELS[report.section] ?? report.section}</span>
      <span className="tabular-nums text-ink-soft">
        {parts.join(", ") || (report.failed.length > 0 ? "" : "rien à changer")}
        {report.failed.length > 0 && (
          <strong className="ml-2 font-semibold text-err">{report.failed.length} en échec</strong>
        )}
      </span>
    </li>
  );
}

function OutcomeDetail({ outcome }: { outcome: Outcome }) {
  const { plan } = outcome;
  const lines = plan
    ? [
        plan.wifi.targetApi !== "none" &&
          `WiFi : ${plan.wifi.sourceApi ?? "?"} → ${plan.wifi.targetApi}${plan.wifi.radios.length > 0 ? ` (${plan.wifi.radios.join(", ")})` : ""}`,
        plan.mikhmon.sourceLabel && `MikHmon : ${plan.mikhmon.sourceLabel} → ${plan.mikhmon.targetLabel}`,
        plan.hotspot?.validated && `Hotspot : ${plan.hotspot.server} → pool ${plan.hotspot.addressPool}`,
        ...plan.adjustments,
      ].filter((line): line is string => Boolean(line))
    : [];
  return (
    <section className="rounded-xl border border-line p-4">
      <h3 className="text-sm font-semibold text-ink">
        {outcome.outcome === "failed" ? "À corriger avant de reprendre" : outcome.dryRun ? "Ce qui serait fait" : "Résultat"}
      </h3>
      {plan?.blockers.map((blocker) => (
        <p key={blocker} className="mt-3 flex items-start gap-2 rounded-lg bg-err-soft px-3 py-2 text-[13px] leading-5 text-ink">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-err" />
          {blocker}
        </p>
      ))}
      {lines.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-4 text-[13px] leading-5 text-ink-soft">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {outcome.rows.length > 0 && (
        <ul role="list" className="mt-3 divide-y divide-line-soft border-t border-line-soft">
          {outcome.rows.map((report) => (
            <ReportLine key={report.section} report={report} />
          ))}
        </ul>
      )}
    </section>
  );
}

const choice =
  "flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5 hover:bg-clay has-[:checked]:border-ink has-[:checked]:bg-clay has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";
const radio = "mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--slate-deep)] outline-none";
const legend = "mb-2 text-[15px] font-semibold text-ink";

/**
 * Restaurer : quelle copie, vers quel routeur, en gardant quoi. Les trois
 * questions dans l'ordre où elles se posent, puis trois boutons du plus
 * prudent au plus engageant.
 */
export default function RestoreSheet({
  row,
  routers,
  today,
  copyId,
  onCopy,
  target,
  onTarget,
  purge,
  onPurge,
  busy,
  pending,
  feedback,
  outcome,
  live,
  onScan,
  onRestore,
  onCancel,
  onDelete,
  onReset,
  onClose,
}: {
  row: FleetRow;
  routers: RouterOption[];
  today: Date;
  copyId: string | null;
  onCopy: (id: string) => void;
  target: string;
  onTarget: (id: string) => void;
  purge: boolean;
  onPurge: (purge: boolean) => void;
  busy: boolean;
  pending: boolean;
  feedback: RowNote | null;
  outcome: Outcome | null;
  live: Live | null;
  onScan: (copy: Backup) => void;
  onRestore: (copy: Backup, dryRun: boolean) => void;
  onCancel: () => void;
  onDelete: (copy: Backup) => void;
  /** Quitte le compte rendu d'une restauration finie, choix conservés. */
  onReset: () => void;
  onClose: () => void;
}) {
  const [allCopies, setAllCopies] = useState(false);
  const running = live && row.copies.some((copy) => copy.id === live.backupId) ? live : null;
  // Une restauration lancée épingle SA copie.
  const copy = row.copies.find((c) => c.id === (running?.backupId ?? copyId)) ?? row.copies[0];
  const result = outcome && outcome.backupId === copy?.id ? outcome : null;

  // Le résultat arrive sous le formulaire : sans cela, un clic sur « Simuler »
  // semblait ne rien produire.
  const answer = useRef<HTMLDivElement>(null);
  const started = running?.startedAt;
  useEffect(() => {
    if (result || started) answer.current?.scrollIntoView({ block: "start" });
  }, [result, started]);

  if (!copy) return null;

  const chosen = routers.find((r) => r.id === (running?.targetRouterId ?? target));
  const copies = allCopies ? row.copies : row.copies.slice(0, COPIES_SHOWN);

  return (
    <Sheet
      wide
      label={`Restaurer ${row.name}`}
      onClose={onClose}
      header={
        <div className="flex min-w-0 items-center gap-3">
          <RouterThumb model={row.model} size={44} />
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-ink">Restaurer {row.name}</h2>
            <p className="truncate text-[13px] text-ink-soft">{hardwareLabel(row.model, row.rosVersion)}</p>
          </div>
        </div>
      }
    >
      {running ? (
        <div ref={answer} className="scroll-mt-5 space-y-4">
          <RestoreLive
            source={{ name: copy.routerName, model: copy.model }}
            target={chosen ?? { name: "?", model: null }}
            counts={copy.counts}
            progress={running.progress}
            status={running.status}
            startedAt={running.startedAt}
            onCancel={onCancel}
            cancelling={pending}
          />
          <Feedback note={feedback} />
          {result && <OutcomeDetail outcome={result} />}
          {running.status !== "running" && (
            <button type="button" onClick={onReset} className={buttonClass({ variant: "outline", className: "max-sm:w-full" })}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              Relancer une restauration
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-full flex-col gap-7">
          <fieldset>
            <legend className={legend}>Quelle copie remettre ?</legend>
            <ul role="list" className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {copies.map((item, index) => (
                <li key={item.id} className="flex items-center gap-1 pr-2 has-[:checked]:bg-clay">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-3 pl-3.5">
                    <input
                      type="radio"
                      name="copie"
                      className={radio}
                      checked={item.id === copy.id}
                      onChange={() => onCopy(item.id)}
                      disabled={busy}
                    />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-ink">
                        <span className="inline-block first-letter:uppercase">{copyDate(item.createdAt, today)}</span>
                        {index === 0 && <Badge tone="ok">La plus récente</Badge>}
                        {item.trigger !== "auto" && <Badge>Manuelle</Badge>}
                      </span>
                      <span className="mt-0.5 block text-[13px] tabular-nums text-ink-soft">
                        {plural(item.counts.hotspotUsers ?? 0, "ticket")} · {plural(item.counts.hotspotUserProfiles ?? 0, "profil")} ·{" "}
                        {formatSize(item.sizeBytes)}
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDelete(item)}
                    disabled={busy}
                    aria-label={`Supprimer la copie ${copyDate(item.createdAt, today)}`}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "btn-icon text-ink-soft hover:text-err" })}
                  >
                    <Trash2 aria-hidden="true" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            {row.copies.length > COPIES_SHOWN && !allCopies && (
              <button type="button" onClick={() => setAllCopies(true)} className="btn btn-sm btn-ghost mt-2">
                Voir {plural(row.copies.length - COPIES_SHOWN, "copie")} de plus
              </button>
            )}
          </fieldset>

          <Field
            id="restore-target"
            label={<span className="text-[15px] font-semibold">Sur quel routeur ?</span>}
            hint="Le rechange doit être en ligne et déjà configuré."
          >
            <Select value={target} onChange={(event) => onTarget(event.target.value)} disabled={busy}>
              <option value="">Choisir…</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.id === row.routerId ? " (routeur d’origine)" : ""}
                  {STATUS[r.status] ?? " (hors ligne)"}
                </option>
              ))}
            </Select>
          </Field>

          <fieldset>
            <legend className={legend}>Et les tickets déjà sur ce routeur ?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={choice}>
                <input type="radio" name="mode" className={radio} checked={!purge} onChange={() => onPurge(false)} disabled={busy} />
                <span>
                  <span className="block text-sm font-semibold text-ink">Les garder</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-ink-soft">Ceux de la copie s’ajoutent, rien n’est écrasé.</span>
                </span>
              </label>
              <label className={choice}>
                <input type="radio" name="mode" className={radio} checked={purge} onChange={() => onPurge(true)} disabled={busy} />
                <span>
                  <span className="block text-sm font-semibold text-ink">Les effacer d’abord</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-ink-soft">
                    Tickets, profils et cookies sont vidés, puis l’ancien routeur passe en « remplacé ».
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div ref={answer} className="scroll-mt-5 space-y-4 empty:hidden">
            {chosen && (
              <RestoreTopology
                source={sourceNode(copy)}
                target={targetNode(chosen)}
                channels={buildTopologyChannels(
                  copy,
                  (result?.plan ?? null) as PlanLike | null,
                  result && !result.dryRun ? (result.outcome === "done" ? "done" : "failed") : result?.plan ? "planned" : "idle",
                )}
              />
            )}
            {result && <OutcomeDetail outcome={result} />}
          </div>

          {/* Collé en bas : les boutons et leur réponse restent sous le pouce,
              quelle que soit la longueur du compte rendu. */}
          <div className="sticky -bottom-[max(1.5rem,env(safe-area-inset-bottom))] -mx-4 -mb-[max(1.5rem,env(safe-area-inset-bottom))] mt-auto border-t border-line bg-paper px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:px-6">
            <Feedback note={feedback} className="mb-3" />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <p className="hidden min-w-0 flex-1 text-[13px] leading-5 text-ink-soft sm:block">Scanner et Simuler n’écrivent rien sur le routeur.</p>
              <button type="button" onClick={() => onScan(copy)} disabled={busy || !target} className={buttonClass({ variant: "outline" })}>
                <ScanLine aria-hidden="true" className="h-4 w-4" />
                Scanner
              </button>
              <button type="button" onClick={() => onRestore(copy, true)} disabled={busy || !target} className={buttonClass({ variant: "outline" })}>
                Simuler
              </button>
              <button
                type="button"
                onClick={() => onRestore(copy, false)}
                disabled={busy || !target}
                className={buttonClass({ variant: "primary", className: "max-sm:col-span-2" })}
              >
                {pending ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden="true" className="h-4 w-4" />}
                Restaurer
              </button>
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function Feedback({ note, className = "" }: { note: RowNote | null; className?: string }) {
  return (
    <div role="status" className={`empty:hidden ${className}`}>
      {note && (
        <p className={`rounded-lg px-3 py-2 text-sm leading-5 text-ink ${note.kind === "ok" ? "bg-ok-soft" : "bg-err-soft"}`}>{note.text}</p>
      )}
    </div>
  );
}
