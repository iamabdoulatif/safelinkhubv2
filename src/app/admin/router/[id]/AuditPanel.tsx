"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  Loader2,
  AlertOctagon,
  ChevronDown,
  AlertTriangle,
  CheckCircle2,
  Info,
  Wrench,
  RefreshCw,
  Power,
} from "lucide-react";
import { fixRouterApiPort, runRouterAudit } from "@/lib/mikrotik/actions";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";
import { applyRouterFix, type RouterFixResult } from "@/components/mikrotik/apply-router-fix";
import { startRouterUpdateJob } from "@/lib/mikrotik/update-job-actions";
import { followAutoSetupJob } from "@/app/admin/settings/router-setup/follow-job";
import RouterAdminForm from "./RouterAdminForm";
import type { AuditFinding, AuditSeverity, RouterAudit } from "@/lib/mikrotik/router-audit";
import NetworkGuide from "./NetworkGuide";
import { useTr } from "@/lib/i18n/phrases/client";
import type { Tr } from "@/lib/i18n/phrases/translate";

// Une réponse perdue (coupure, délai, mise à jour du site) levée dans une
// transition remplace TOUTE la page par « Impossible de charger cette page ».
const REPONSE_PERDUE = "Réponse perdue. Rechargez la page, puis relancez le diagnostic.";
const lireDiagnostic = (routerId: string): ReturnType<typeof runRouterAudit> =>
  runRouterAudit(routerId).catch(() => ({ error: REPONSE_PERDUE }));

const SEV: Record<
  AuditSeverity,
  { label: string; icon: typeof Info; text: string; bg: string; border: string }
> = {
  error: { label: "Critique", icon: AlertOctagon, text: "text-err", bg: "bg-err/10", border: "border-err" },
  warn: { label: "À corriger", icon: AlertTriangle, text: "text-warn", bg: "bg-warn/10", border: "border-warn" },
  info: { label: "Info", icon: Info, text: "text-ink-soft", bg: "bg-clay", border: "border-line" },
  ok: { label: "OK", icon: CheckCircle2, text: "text-ok", bg: "bg-ok/10", border: "border-ok" },
};

function scoreTone(tr: Tr, score: number) {
  if (score >= 80) return { text: "text-ok", stroke: "stroke-ok", label: tr("Bon état") };
  if (score >= 50) return { text: "text-warn", stroke: "stroke-warn", label: tr("À améliorer") };
  return { text: "text-err", stroke: "stroke-err", label: tr("Défauts importants") };
}

/** Anneau du score : un seul trait, sa longueur est la note. */
function ScoreRing({ score, tone }: { score: number; tone: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 72 72" aria-hidden="true" className="h-[72px] w-[72px] shrink-0 -rotate-90 md:h-20 md:w-20">
      <circle cx="36" cy="36" r={r} fill="none" strokeWidth="5" className="stroke-clay" />
      <circle
        cx="36"
        cy="36"
        r={r}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, score)) / 100)}
        className={`${tone} transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none`}
      />
    </svg>
  );
}

export default function AuditPanel({ routerId }: { routerId: string }) {
  const tr = useTr();
  const [audit, setAudit] = useState<RouterAudit | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Décalage de port API détecté par la sonde quand la connexion échoue :
     le seul défaut réparable SANS que le diagnostic ait pu s'exécuter. */
  const [portFix, setPortFix] = useState<{ configured: number; found: number } | null>(null);
  const [isAnalyzing, startAnalyze] = useTransition();
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [isFixing, startFix] = useTransition();
  /* reboot : le correctif est posé, un redémarrage l'applique (bouton).
     busy : opération longue suivie en direct. */
  const [fixMsg, setFixMsg] = useState<{
    id: string;
    ok: boolean;
    text: string;
    reboot?: boolean;
    busy?: boolean;
  } | null>(null);
  /* Un correctif que SEUL le compte administrateur du routeur peut appliquer :
     « policy » gouverne les permissions, le compte de service ne se l'accorde
     pas lui-même (voir RouterAdminForm). */
  const [besoinAdmin, setBesoinAdmin] = useState<string | null>(null);

  /* L'onglet Santé s'ouvre sur un état, pas sur un bouton : l'analyse part
     d'elle-même, une fois par ouverture. */
  const started = useRef(false);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    analyze();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function analyze() {
    startAnalyze(async () => {
      setError(null);
      setFixMsg(null);
      setPortFix(null);
      const res = await lireDiagnostic(routerId);
      if (res?.error) {
        setError(res.error);
        if (res.apiPortFix?.kind === "mismatch") {
          setPortFix({ configured: res.apiPortFix.configured, found: res.apiPortFix.found });
        }
        return;
      }
      if (res?.audit) setAudit(res.audit);
    });
  }

  function applyFix(finding: AuditFinding, admin?: { username: string; password: string }) {
    const kind = finding.fix;
    if (!kind) return;
    setFixingId(finding.id);
    startFix(async () => {
      setFixMsg(null);
      const res = await applyRouterFix(routerId, kind, admin).catch((): RouterFixResult => ({ error: REPONSE_PERDUE }));
      setFixingId(null);
      if (res?.error) {
        setFixMsg({ id: finding.id, ok: false, text: res.error });
        // Le routeur ne refuse pas le correctif : il refuse CE compte. On
        // demande l'autre, au lieu de laisser l'opérateur devant un mur.
        setBesoinAdmin(res.needsAdmin ? finding.id : null);
        return;
      }
      setBesoinAdmin(null);
      setFixMsg({
        id: finding.id,
        ok: true,
        text: res?.summary ?? tr("Correctif appliqué."),
        reboot: res?.needsReboot === true,
      });
      // Ré-analyse auto pour refléter l'état corrigé — sauf la migration MikHmon,
      // longue et lancée en arrière-plan : l'utilisateur ré-analyse après ~2 min.
      if (finding.fix !== "mikhmon") {
        const fresh = await lireDiagnostic(routerId);
        if (fresh?.audit) setAudit(fresh.audit);
      }
    });
  }

  /** Applique le firmware posé : redémarre, attend le retour du routeur et vérifie
   *  sa version. Le serveur mène l'opération : fermer la page ne l'arrête pas. */
  function rebootForFirmware(id: string) {
    setFixingId(id);
    setFixMsg({
      id,
      ok: true,
      busy: true,
      text: tr("Redémarrage en cours, puis vérification du firmware : comptez 2 à 5 minutes. Vous pouvez quitter cette page, l'opération continue."),
    });
    startFix(async () => {
      const fail = (text: string) => setFixMsg({ id, ok: false, text, reboot: true });
      const job = await startRouterUpdateJob(routerId, { routeros: false }).catch(() => ({ error: REPONSE_PERDUE }));
      if (!job || "error" in job) return fail(job?.error ?? tr("Redémarrage impossible à lancer."));
      const outcome = await followAutoSetupJob<{ error?: string; changes?: string[] }>(job.jobId, {
        isCancelled: () => closed.current,
      });
      if (outcome.kind === "cancelled") return;
      if (outcome.kind !== "done") {
        return fail(tr("Suivi interrompu, résultat inconnu. Ré-analysez le routeur avant de relancer un redémarrage."));
      }
      const error = outcome.result?.error ?? outcome.error;
      if (error) return fail(error);
      const changes = outcome.result?.changes ?? [];
      setFixMsg({
        id,
        ok: true,
        text: changes.length ? tr("Routeur redémarré et vérifié : {0}.", [changes.join(", ")]) : tr("Le firmware était déjà à jour."),
      });
      const fresh = await lireDiagnostic(routerId);
      if (fresh?.audit) setAudit(fresh.audit);
    });
  }

  // ── Avant le premier résultat : analyse en cours, ou ce qui l'a empêchée ──
  if (!audit) {
    return (
      <div className="rounded-2xl border border-line bg-paper p-5 md:p-6">
        <div className="flex items-center gap-5">
          <span className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full border-[5px] border-clay md:h-20 md:w-20">
            {isAnalyzing && <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-ink-soft" />}
          </span>
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-lg font-semibold tracking-tight text-ink">
              {isAnalyzing ? tr("Analyse du routeur…") : error ? tr("Analyse impossible") : tr("Santé du routeur")}
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              {isAnalyzing
                ? tr("Débit, Wi-Fi, ports, MikHmon et réseau : une vingtaine de contrôles, quelques secondes.")
                : tr(error) ?? tr("Compare la configuration aux bonnes pratiques de l'auto-setup.")}
            </p>
            {isAnalyzing && (
              <div aria-hidden="true" className="mt-4 h-1 overflow-hidden rounded-full bg-clay">
                <div className="h-full w-1/3 animate-pulse rounded-full bg-ink/25" />
              </div>
            )}
          </div>
        </div>
        {!isAnalyzing && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-line-soft pt-4">
            {portFix && (
              <button
                type="button"
                disabled={isFixing}
                onClick={() =>
                  startFix(async () => {
                    const res = await fixRouterApiPort(routerId).catch(() => ({ error: REPONSE_PERDUE }));
                    if (res?.error) return setError(res.error);
                    setPortFix(null);
                    setError(null);
                    analyze();
                  })
                }
                className="inline-flex h-10 items-center rounded-full bg-slate-deep px-4 text-sm font-semibold text-paper hover:bg-brand hover:text-slate-deep disabled:opacity-50"
              >
                {tr("Corriger le port API (")}{portFix.configured} → {portFix.found})
              </button>
            )}
            <button
              type="button"
              onClick={analyze}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-ink hover:border-ink"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
              {error ? tr("Réessayer") : tr("Lancer l'analyse")}
            </button>
          </div>
        )}
      </div>
    );
  }

  const tone = scoreTone(tr, audit.score);
  const actionable = audit.findings
    .filter((f) => f.severity === "error" || f.severity === "warn")
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  const passed = audit.findings.filter((f) => f.severity === "ok");
  const infos = audit.findings.filter((f) => f.severity === "info");
  const total = Math.max(1, audit.counts.error + audit.counts.warn + audit.counts.ok);
  // Point réglé : il quitte la liste, sa confirmation reste affichée.
  const settledMsg = fixMsg && !actionable.some((f) => f.id === fixMsg.id) ? fixMsg : null;

  return (
    <div className="space-y-4">
      {/* ── Bilan : la note, le verdict, la répartition des contrôles ── */}
      <section aria-label={tr("Bilan de santé")} className="rounded-2xl border border-line bg-paper p-5 md:p-6">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-4">
          <div className="relative grid shrink-0 place-items-center sm:row-span-2">
            <ScoreRing score={audit.score} tone={tone.stroke} />
            <span className="absolute text-xl font-semibold tabular-nums tracking-tight text-ink md:text-2xl">
              {audit.score}
            </span>
          </div>
          <div className="flex min-w-0 items-start justify-between gap-3 sm:self-end">
            <div className="min-w-0">
              <p className={`text-lg font-semibold tracking-tight ${tone.text}`}>{tr(tone.label)}</p>
              <p className="mt-0.5 truncate text-sm text-ink-soft">
                <span className="hidden sm:inline">{audit.board} · </span>RouterOS {audit.version}
              </p>
            </div>
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={analyze}
              aria-label={tr("Ré-analyser le routeur")}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink disabled:opacity-60"
            >
              <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${isAnalyzing ? "animate-spin motion-reduce:animate-none" : ""}`} />
              <span className="hidden sm:inline">{isAnalyzing ? tr("Analyse…") : tr("Ré-analyser")}</span>
            </button>
          </div>
          {/* Répartition : trois segments à plat, proportionnels. */}
          <div className="col-span-2 sm:col-span-1 sm:col-start-2 sm:self-start">
            <div aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {audit.counts.error > 0 && <span className="bg-err" style={{ flexGrow: audit.counts.error }} />}
              {audit.counts.warn > 0 && <span className="bg-warn/45" style={{ flexGrow: audit.counts.warn }} />}
              {audit.counts.ok > 0 && <span className="bg-ok" style={{ flexGrow: audit.counts.ok }} />}
            </div>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
              <span><span className="font-semibold tabular-nums text-err">{audit.counts.error}</span>{tr(audit.counts.error > 1 ? " critiques" : " critique")}</span>
              <span><span className="font-semibold tabular-nums text-warn">{audit.counts.warn}</span>{tr(" à corriger")}</span>
              <span><span className="font-semibold tabular-nums text-ok">{audit.counts.ok}</span>{tr(audit.counts.ok > 1 ? " conformes" : " conforme")}</span>
              <span className="sr-only">{tr("sur {0} contrôles", [total])}</span>
            </p>
          </div>
        </div>
      </section>

      {settledMsg && (
        <p
          role={settledMsg.ok ? "status" : "alert"}
          className={`rounded-2xl px-5 py-3 text-sm font-medium ${
            settledMsg.ok ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
          }`}
        >
          {tr(settledMsg.text)}
        </p>
      )}

      {/* ── Ce qu'il faut faire, le plus grave d'abord ── */}
      {actionable.length === 0 ? (
        <p className="flex items-center gap-3 rounded-2xl border border-line bg-paper px-5 py-4 text-sm text-ink">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-ok" />
          {tr("Rien à corriger : la configuration suit les bonnes pratiques.")}
        </p>
      ) : (
        <section aria-label={tr("Points à traiter")} className="overflow-hidden rounded-2xl border border-line bg-paper">
          <h3 className="border-b border-line-soft px-5 py-3 text-sm font-semibold text-ink">
            {tr("À traiter ")}<span className="ml-1 tabular-nums text-ink-soft">{actionable.length}</span>
          </h3>
          <ul className="divide-y divide-line-soft">
          {actionable.map((f) => {
            const s = SEV[f.severity];
            const busy = isFixing && fixingId === f.id;
            const msg = fixMsg?.id === f.id ? fixMsg : null;
            return (
              <li key={f.id}>
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 hidden h-2 w-2 shrink-0 rounded-full sm:block ${
                      f.severity === "error" ? "bg-err" : "border-2 border-warn"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className={`font-semibold ${s.text}`}>{tr(s.label)}</span>
                      <span aria-hidden="true" className="text-line-strong">·</span>
                      <span className="text-ink-soft">{tr(f.area)}</span>
                    </p>
                    <p className="mt-1 text-sm font-semibold text-ink">{tr(f.title)}</p>
                    <p className="mt-0.5 text-sm leading-6 text-ink-soft">{tr(f.detail)}</p>
                    {/* Un contrôle non fait se relance : rien à traiter sur place. */}
                    {!f.fix && !["walled-garden", "analyse-incomplete", "scripts-non-verifies"].includes(f.id) && (
                      <p className="mt-1.5 text-xs text-ink-soft">
                        {tr("À traiter sur place : câble, appareil, ou relance de l'auto-setup.")}
                      </p>
                    )}
                  </div>
                  {/* Firmware posé : reste le redémarrage, proposé sous le message. */}
                  {f.fix && !msg?.reboot && !msg?.busy && (
                    <button
                      type="button"
                      disabled={isFixing}
                      onClick={() => applyFix(f)}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 self-stretch rounded-full bg-slate-deep px-4 text-[13px] font-semibold text-paper transition-colors hover:bg-brand hover:text-slate-deep disabled:opacity-60 sm:self-start"
                    >
                      {busy ? (
                        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wrench aria-hidden="true" className="h-4 w-4" />
                      )}
                      {busy ? tr("Correction…") : tr(ROUTER_FIXES[f.fix].label)}
                    </button>
                  )}
                </div>
                {msg && (
                  <div
                    className={`mx-5 mb-4 flex flex-col gap-3 rounded-xl px-3 py-2 text-sm font-medium sm:flex-row sm:items-center sm:justify-between ${
                      msg.ok ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
                    }`}
                  >
                    <p role={msg.ok ? "status" : "alert"} className="flex min-w-0 items-start gap-2">
                      {msg.busy && (
                        <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
                      )}
                      <span>{tr(msg.text)}</span>
                    </p>
                    {msg.reboot && (
                      <button
                        type="button"
                        disabled={isFixing}
                        onClick={() => rebootForFirmware(f.id)}
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-slate-deep px-4 text-[13px] font-semibold text-paper transition-colors hover:bg-brand hover:text-slate-deep disabled:opacity-60"
                      >
                        <Power aria-hidden="true" className="h-4 w-4" />
                        {tr("Redémarrer maintenant")}
                      </button>
                    )}
                  </div>
                )}
                {besoinAdmin === f.id && (
                  <RouterAdminForm
                    className="mx-5 mb-4"
                    busy={busy}
                    disabled={isFixing}
                    submitLabel={tr("Appliquer avec ce compte")}
                    onSubmit={(admin) => applyFix(f, admin)}
                  />
                )}
                {f.id === "eth-100m" && <NetworkGuide />}
              </li>
            );
          })}
          </ul>
        </section>
      )}

      {/* ── Ce qui va bien, replié ── */}
      {(passed.length > 0 || infos.length > 0) && (
        <details className="group rounded-2xl border border-line bg-paper">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-3 text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span>
              {tr("Contrôles conformes et informations")}{" "}
              <span className="tabular-nums text-ink-soft">{passed.length + infos.length}</span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 text-ink-soft transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <ul className="divide-y divide-line-soft border-t border-line-soft">
            {[...passed, ...infos].map((f) => {
              const s = SEV[f.severity];
              const Icon = s.icon;
              return (
                <li key={f.id} className="flex items-start gap-3 px-5 py-2.5">
                  <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${s.text}`} />
                  <p className="min-w-0 text-sm">
                    <span className="font-medium text-ink">{tr(f.title)}</span>
                    <span className="ml-2 text-ink-soft">{tr(f.detail)}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
