"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, X } from "lucide-react";
import { SearchField, Segments, type Segment } from "@/components/ui/Filters";
import {
  startBackupJob,
  restoreBackup,
  startRestoreJob,
  getRestoreJob,
  cancelRestoreJob,
  deleteBackup,
  scanTargetForRestore,
} from "@/lib/mikrotik/backup-actions";
import { type LiveProgress, type LiveStatus } from "./RestoreLive";
import BackupRow, { type RowNote } from "./BackupRow";
import FleetCoverage from "./FleetCoverage";
import RestoreSheet, { type Live, type Outcome, type Plan, type Report } from "./RestoreSheet";
import { buildFleet, copyDate, formatSize, plural, type Backup, type CoverageState, type FleetRow, type RouterOption } from "./backup-fleet";

type Filter = "all" | "todo" | "fresh" | "retired";

const FILTERS: Record<Filter, (state: CoverageState) => boolean> = {
  all: () => true,
  todo: (state) => state === "none" || state === "late",
  fresh: (state) => state === "fresh",
  retired: (state) => state === "retired",
};
const SECTIONS: { filter: Exclude<Filter, "all">; title: string }[] = [
  { filter: "todo", title: "À sauvegarder" },
  { filter: "fresh", title: "À jour" },
  { filter: "retired", title: "Routeurs retirés" },
];

export default function BackupsManager({
  backups,
  routers,
  initialJob,
  now,
}: {
  backups: Backup[];
  routers: RouterOption[];
  /** Heure du rendu serveur : « en retard » se juge pareil des deux côtés. */
  now: string;
  // Job de restauration déjà en cours au chargement (voir page.tsx) : l'UI
  // reprend le suivi là où il en est, pour survivre à un rafraîchissement.
  initialJob?: { jobId: string; backupId: string; targetRouterId: string } | null;
}) {
  const navRouter = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  // Copie manuelle : le routeur en cours, puis le résultat, écrits sur SA ligne.
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [rowNote, setRowNote] = useState<(RowNote & { key: string }) | null>(null);
  // Panneau de restauration : le routeur ouvert et les choix en cours.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [target, setTarget] = useState(initialJob?.targetRouterId ?? "");
  // « Remplacer » : vider les profils, tickets et cookies de la cible avant de
  // reposer la sauvegarde — pour un rechange qui prend la place d'un routeur
  // défaillant, dont les anciens tickets n'ont plus de client.
  const [purge, setPurge] = useState(false);
  const [feedback, setFeedback] = useState<RowNote | null>(null);
  const [reports, setReports] = useState<Outcome | null>(null);
  // Une restauration réelle tourne désormais en tâche de fond (elle dure des
  // minutes, au-delà de la limite ~100 s de Cloudflare) : on garde l'id du job et
  // on interroge son avancement, plutôt que d'attendre une réponse synchrone qui
  // serait coupée en plein vol. Amorcé depuis initialJob si une restauration
  // était déjà en cours au chargement.
  const [activeJob, setActiveJob] = useState<{ backupId: string; jobId: string } | null>(
    initialJob ? { backupId: initialJob.backupId, jobId: initialJob.jobId } : null,
  );
  // Tableau de bord vivant (RestoreLive) : dernier avancement sondé, conservé
  // après la fin pour laisser les chiffres finaux à l'écran.
  const [live, setLive] = useState<Live | null>(
    initialJob
      ? { backupId: initialJob.backupId, targetRouterId: initialJob.targetRouterId, status: "running", progress: null, startedAt: Date.now() }
      : null,
  );

  // Sondage du job : chaque requête est brève (bien en deçà des 100 s), donc
  // jamais coupée. S'arrête au premier état terminal, ou si le heartbeat est figé
  // (conteneur redémarré → « stale »).
  useEffect(() => {
    if (!activeJob) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stop = () => {
      setActiveJob(null);
    };

    const poll = async () => {
      const res = await getRestoreJob(activeJob.jobId);
      if (cancelled) return;

      if (!res || ("error" in res && res.error)) {
        setLive((l) => (l ? { ...l, status: "error" } : l));
        setFeedback({
          kind: "err",
          text: (res && "error" in res && res.error) || "Suivi de la restauration impossible.",
        });
        stop();
        return;
      }
      if ("stale" in res && res.stale) {
        setLive((l) => (l ? { ...l, status: "error" } : l));
        setFeedback({
          kind: "err",
          text: "Restauration interrompue (le serveur a redémarré). Relancez-la : les tickets seront réalignés sur la sauvegarde.",
        });
        stop();
        navRouter.refresh();
        return;
      }

      const progress = (res.progress ?? null) as {
        reports?: Report[];
        plan?: Plan | null;
        ticketsDone?: number;
        ticketsTotal?: number;
        portal?: { installed: boolean; templateName?: string | null; error?: string };
      } | null;

      const liveStatus: LiveStatus =
        res.status === "running" || res.status === "done" || res.status === "cancelled" ? res.status : "error";
      setLive((l) => (l ? { ...l, status: liveStatus, progress: progress as LiveProgress | null } : l));

      if (res.status === "running") {
        // Les salves partent toutes les ~1 s : sonder plus vite ne montrerait rien de plus.
        timer = setTimeout(poll, 1500);
        return;
      }

      // État terminal (done | error).
      if (res.status === "done") {
        setReports({
          backupId: activeJob.backupId,
          dryRun: false,
          outcome: "done",
          rows: (progress?.reports ?? []) as Report[],
          plan: (progress?.plan ?? null) as Plan | null,
        });
        const portal = progress?.portal;
        const portalKo = portal && portal.installed === false;
        setFeedback({
          kind: portalKo ? "err" : "ok",
          text: portalKo
            ? `Tickets restaurés, mais portail NON réinstallé : ${portal?.error ?? "erreur"}.`
            : "Restauration terminée.",
        });
      } else if (res.status === "cancelled") {
        setReports({
          backupId: activeJob.backupId,
          dryRun: false,
          outcome: "failed",
          rows: (progress?.reports ?? []) as Report[],
          plan: (progress?.plan ?? null) as Plan | null,
        });
        setFeedback({ kind: "err", text: res.error ?? "Restauration annulée." });
      } else {
        if (progress?.plan) {
          setReports({
            backupId: activeJob.backupId,
            dryRun: false,
            outcome: "failed",
            rows: (progress?.reports ?? []) as Report[],
            plan: progress.plan as Plan,
          });
        }
        setFeedback({ kind: "err", text: res.error ?? "Restauration échouée." });
      }
      stop();
      navRouter.refresh();
    };

    timer = setTimeout(poll, 1500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeJob, navRouter]);

  // Tout est verrouillé pendant qu'un job tourne : lancer une autre opération sur
  // le parc pendant une restauration en cours n'a pas de sens.
  const busy = pending || activeJob !== null;

  function runBackup(row: FleetRow) {
    const routerId = row.routerId;
    if (!routerId || busy) return;
    const say = (kind: RowNote["kind"], text: string) => setRowNote({ key: row.key, kind, text });
    setRowNote(null);
    setSavingKey(row.key);
    startTransition(async () => {
      try {
        // Tâche de fond + sondage (voir startBackupJob) : lire un millier de
        // tickets sur un routeur chargé dépasse la coupure ~100 s de Cloudflare.
        const start = await startBackupJob(routerId);
        if (!start || !("jobId" in start) || !start.jobId) {
          say("err", (start && "error" in start && start.error) || "Sauvegarde impossible.");
          return;
        }
        for (;;) {
          await new Promise((r) => setTimeout(r, 2500));
          const res = await getRestoreJob(start.jobId);
          if (!res || ("error" in res && res.error)) {
            say("err", (res && "error" in res && res.error) || "Suivi de la sauvegarde impossible.");
            return;
          }
          if (res.status === "running" && !res.stale) continue;
          if (res.status !== "done") {
            say("err", res.error ?? "Sauvegarde interrompue (le serveur a redémarré). Relancez-la.");
            return;
          }
          const backup = (res.progress as { backup?: { counts?: Record<string, number>; warnings?: string[]; compressedBytes?: number } } | null)?.backup;
          const base = `Copie créée : ${plural(backup?.counts?.hotspotUsers ?? 0, "ticket")}, ${plural(backup?.counts?.hotspotUserProfiles ?? 0, "profil")} (${formatSize(backup?.compressedBytes ?? 0)}).`;
          // Une section illisible ne fait pas échouer la capture, mais la taire
          // ferait passer une sauvegarde amputée pour complète.
          const warnings = backup?.warnings ?? [];
          if (warnings.length > 0) say("err", `${base} Sections incomplètes : ${warnings.join(" ; ")}`);
          else say("ok", base);
          navRouter.refresh();
          return;
        }
      } catch {
        say("err", "Connexion perdue pendant la sauvegarde. Rechargez la page pour voir si la copie est arrivée.");
      } finally {
        setSavingKey(null);
      }
    });
  }

  function runRestore(backup: Backup, dryRun: boolean) {
    const targetId = target;
    if (!targetId || busy) return;
    setFeedback(null);
    setReports(null);
    setLive(null);

    // Restauration RÉELLE → job de fond + sondage. Le clic répond en quelques
    // millisecondes ; l'écriture des milliers de tickets se poursuit côté serveur
    // hors de toute requête HTTP (sinon Cloudflare couperait à ~100 s).
    if (!dryRun) {
      if (
        purge &&
        !window.confirm(
          "Remplacer : TOUS les tickets, profils, sessions et cookies actuels du routeur cible seront supprimés avant la restauration, puis l'ancien routeur sera marqué « remplacé » dans le parc. Continuer ?",
        )
      ) {
        return;
      }
      startTransition(async () => {
        const res = await startRestoreJob(backup.id, targetId, purge);
        if (res && "error" in res && res.error) {
          // Un refus immédiat (déjà un job en cours) ne crée pas de sondage.
          setFeedback({ kind: "err", text: res.error });
          return;
        }
        if (res && "success" in res && res.jobId) {
          setLive({ backupId: backup.id, targetRouterId: targetId, status: "running", progress: null, startedAt: Date.now() });
          setActiveJob({ backupId: backup.id, jobId: res.jobId });
          setFeedback({
            kind: "ok",
            text: "Restauration lancée. Elle continue même si vous quittez cette page.",
          });
        }
      });
      return;
    }

    // Simulation (dryRun) : lecture brève, reste synchrone.
    startTransition(async () => {
      const res = await restoreBackup(backup.id, targetId, true, purge);
      if (res && "error" in res && res.error) {
        // Un refus pour blocage rapporte quand même le plan : c'est lui qui dit
        // ce qu'il faut corriger sur le rechange avant de réessayer.
        if ("plan" in res && res.plan) {
          setReports({
            backupId: backup.id,
            dryRun: true,
            outcome: "failed",
            rows: [],
            plan: res.plan as Plan,
          });
        }
        setFeedback({ kind: "err", text: res.error });
        return;
      }
      if (res && "success" in res && res.success) {
        setReports({
          backupId: backup.id,
          dryRun: true,
          outcome: "planned",
          rows: res.reports as Report[],
          plan: (res.plan as Plan) ?? null,
        });
        setFeedback({
          kind: "ok",
          text: "Simulation terminée. Rien n’a été écrit sur le routeur.",
        });
      }
    });
  }

  function cancelActive() {
    if (!activeJob) return;
    if (!window.confirm("Arrêter la restauration ? Ce qui est déjà écrit reste sur le rechange ; un nouveau passage le réalignera.")) return;
    startTransition(async () => {
      const res = await cancelRestoreJob(activeJob.jobId);
      if (res && "error" in res && res.error) setFeedback({ kind: "err", text: res.error });
      else setFeedback({ kind: "ok", text: "Annulation demandée — la restauration s'arrête au prochain tick (quelques secondes)." });
    });
  }

  function runScan(backup: Backup) {
    const targetId = target;
    if (!targetId || busy) return;
    setFeedback(null);
    setReports(null);
    setLive(null);
    startTransition(async () => {
      const res = await scanTargetForRestore(backup.id, targetId);
      if (res && "error" in res && res.error) {
        setFeedback({ kind: "err", text: res.error });
        return;
      }
      if (res && "success" in res && res.success) {
        const plan = res.plan as Plan;
        setReports({ backupId: backup.id, dryRun: true, outcome: "planned", rows: [], plan });
        setFeedback(
          plan.blockers.length > 0
            ? { kind: "err", text: "Ce rechange ne peut pas encore prendre la place de l’ancien. Les blocages sont listés plus haut." }
            : { kind: "ok", text: "Rechange compatible : la copie peut y être restaurée." },
        );
      }
    });
  }

  function remove(row: FleetRow, copy: Backup) {
    if (busy) return;
    const only = row.copies.length === 1 ? ` C'est la seule copie de ${row.name}.` : "";
    if (!window.confirm(`Supprimer définitivement la copie de ${row.name} (${copyDate(copy.createdAt, today)}) ?${only}`)) return;
    startTransition(async () => {
      const res = await deleteBackup(copy.id);
      if (res && "error" in res && res.error) {
        setFeedback({ kind: "err", text: res.error });
        return;
      }
      setReports(null);
      setFeedback({ kind: "ok", text: "Copie supprimée." });
      if (only) setOpenKey(null);
      navRouter.refresh();
    });
  }

  function open(row: FleetRow) {
    // Une restauration en cours (ou son résultat) garde ses propres choix.
    if (!row.copies.some((copy) => copy.id === live?.backupId)) {
      setCopyId(null);
      setTarget("");
      setPurge(false);
      setReports(null);
      setFeedback(null);
    }
    setOpenKey(row.key);
  }

  const today = useMemo(() => new Date(now), [now]);
  const fleet = useMemo(() => buildFleet(backups, routers, today), [backups, routers, today]);
  const count = (key: Filter) => fleet.filter((row) => FILTERS[key](row.state)).length;
  const never = fleet.some((row) => row.state === "none");

  const segments: Segment<Filter>[] = [
    { value: "all", label: "Tous", count: fleet.length },
    { value: "todo", label: "À sauvegarder", count: count("todo"), tone: never ? "err" : "warn" },
    { value: "fresh", label: "À jour", count: count("fresh"), tone: "ok" },
    ...(count("retired") > 0 ? [{ value: "retired" as const, label: "Retirés", count: count("retired") }] : []),
  ];

  const needle = query.trim().toLocaleLowerCase("fr");
  const shown = fleet.filter(
    (row) =>
      FILTERS[filter](row.state) &&
      (!needle || [row.name, row.model, row.rosVersion].some((v) => v?.toLocaleLowerCase("fr").includes(needle))),
  );

  const opened = fleet.find((row) => row.key === openKey);
  const restoring = live && fleet.find((row) => row.copies.some((copy) => copy.id === live.backupId));
  const targetName = routers.find((r) => r.id === live?.targetRouterId)?.name ?? "le rechange";

  return (
    <>
      <FleetCoverage fleet={fleet} />

      {/* Panneau fermé, la restauration continue : elle reste visible ici. */}
      {live && restoring && openKey !== restoring.key && (
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-brand px-4 py-3 text-ink">
          {live.status === "running" && <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin" />}
          <p className="min-w-0 flex-1 basis-56 text-sm">
            <span className="block font-semibold">
              {live.status === "running" ? "Restauration en cours" : live.status === "done" ? "Restauration terminée" : "Restauration interrompue"}
            </span>
            <span className="tabular-nums">
              {restoring.name} vers {targetName}
              {live.status === "running" && live.progress?.ticketsTotal
                ? ` · ${live.progress.ticketsDone ?? 0} / ${plural(live.progress.ticketsTotal, "ticket")}`
                : ""}
            </span>
          </p>
          <button type="button" onClick={() => open(restoring)} className="btn btn-sm btn-secondary">
            {live.status === "running" ? "Suivre" : "Voir le résultat"}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
          {live.status !== "running" && (
            <button type="button" onClick={() => setLive(null)} aria-label="Masquer" className="btn btn-sm btn-icon">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      <section aria-label="Routeurs et copies" className="space-y-6">
        {fleet.length > 0 && (
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchField label="Rechercher un routeur" value={query} onChange={setQuery} placeholder="Nom ou modèle" className="md:flex-1" />
            <Segments label="Filtrer par état" value={filter} onChange={setFilter} options={segments} className="self-start md:self-auto" />
          </div>
        )}

        {fleet.length === 0 ? (
          <p className="rounded-xl border border-line bg-paper px-4 py-10 text-center text-sm text-ink-soft">
            Aucun routeur à protéger pour l’instant. Liez un MikroTik : sa première copie partira la nuit suivante.
          </p>
        ) : shown.length === 0 ? (
          <div className="rounded-xl border border-line bg-paper px-4 py-10 text-center">
            <p className="text-sm font-semibold text-ink">Aucun routeur ne correspond</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              className="btn btn-md btn-outline mt-4"
            >
              Effacer les filtres
            </button>
          </div>
        ) : (
          SECTIONS.map(({ filter: key, title }) => {
            const rows = shown.filter((row) => FILTERS[key](row.state));
            if (rows.length === 0) return null;
            return (
              <div key={key}>
                <h2 className="text-[15px] font-semibold text-ink">
                  {title} <span className="ml-1 font-normal tabular-nums text-ink-soft">{rows.length}</span>
                </h2>
                <ul role="list" className="@container mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
                  {rows.map((row) => (
                    <BackupRow
                      key={row.key}
                      row={row}
                      today={today}
                      saving={savingKey === row.key}
                      busy={busy}
                      note={rowNote?.key === row.key ? rowNote : null}
                      onSave={() => runBackup(row)}
                      onRestore={() => open(row)}
                    />
                  ))}
                </ul>
              </div>
            );
          })
        )}

        {fleet.length > 0 && (
          <p className="text-[13px] leading-5 text-ink-soft">
            Une copie manuelle occupe le routeur quelques secondes et peut ralentir le portail : préférez une heure creuse.
          </p>
        )}
      </section>

      {opened && (
        <RestoreSheet
          key={opened.key}
          row={opened}
          routers={routers}
          today={today}
          copyId={copyId}
          onCopy={(id) => {
            setCopyId(id);
            setReports(null);
            setFeedback(null);
          }}
          target={target}
          onTarget={(id) => {
            setTarget(id);
            setReports(null);
            setFeedback(null);
          }}
          purge={purge}
          onPurge={setPurge}
          busy={busy}
          pending={pending && !savingKey}
          feedback={feedback}
          outcome={reports}
          live={live}
          onScan={runScan}
          onRestore={runRestore}
          onCancel={cancelActive}
          onDelete={(copy) => remove(opened, copy)}
          onReset={() => {
            setLive(null);
            setReports(null);
            setFeedback(null);
          }}
          onClose={() => setOpenKey(null)}
        />
      )}
    </>
  );
}
