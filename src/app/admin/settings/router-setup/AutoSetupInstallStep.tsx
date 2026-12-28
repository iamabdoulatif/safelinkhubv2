"use client";

import { nextInstallStep, setupOptions, type AutoSetupSnapshot } from "@/lib/mikrotik/autosetup-request";
import { mikhmonModel } from "@/lib/mikrotik/mikhmon-models";
import { getAutoSetupProgress } from "@/lib/billing/auto-setup-draft-actions";

/**
 * Étape 4 : Installation. Écran dédié au LANCEMENT de l'auto-setup, séparé du
 * formulaire de l'étape 3 pour que le retour de paiement (GeniusPay renvoie
 * vers ?etape=4) n'ait plus rien à re-saisir ni à re-cliquer : au montage,
 * l'écran restaure l'instantané sessionStorage écrit par l'étape 3, vérifie
 * que la porte de monétisation est passée (paiement confirmé, superadmin ou
 * solde), puis lance TOUT SEUL le job d'auto-setup (startAutoSetupJob), dont
 * il suit l'avancement réel étape par étape.
 *
 * Trois garde-fous plutôt qu'un lancement à l'aveugle :
 * - pas d'instantané (retour dans un autre onglet/navigateur) → message clair
 *   et bouton retour, jamais une config par défaut installée en silence ;
 * - paiement pas encore confirmé (webhook en retard, ou checkout annulé) →
 *   re-vérification automatique toutes les 5 s pendant ~30 s, puis bouton
 *   retour vers l'étape 3 pour repayer ;
 * - le serveur revérifie de toute façon (needsAuthorization) — l'UI n'est
 *   qu'un raccourci.
 *
 * Si l'admin a choisi « Dual-WAN » à l'étape 3, la configuration dual-WAN
 * (PCC + failover, via n8n) est enchaînée automatiquement après le succès du
 * hotspot — sans attendre un second clic. Le prérequis SSH distant n'étant
 * pas toujours actif à ce stade, un échec est affiché avec le lien vers
 * l'onglet « Configurer les services » plutôt que de bloquer le parcours.
 */

import { useEffect, useRef, useState } from "react";
import { useFormulaireNoura } from "@/components/support/noura-ecran";
import PluieInstallation from "./PluieInstallation";
import WinboxPasswordCard from "./WinboxPasswordCard";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  Clock,
  Network,
  Plug,
  Power,
  Router as RouterIcon,
  Server,
  ShieldCheck,
  Split,
  Ticket,
  Wifi,
  X,
  type LucideIcon,
} from "lucide-react";
import { getRecentAutoSetupJob, startAutoSetupJob } from "@/lib/mikrotik/autosetup-job-actions";
import { followAutoSetupJob, JOB_LOST_MESSAGE, JOB_STALE_MESSAGE } from "./follow-job";
import { stepIndex, stepStatus, type AutoSetupStep } from "@/lib/mikrotik/autosetup-steps";
import { getAutoSetupGateStatus } from "@/lib/billing/auto-setup-authorization-actions";
import { internetProvider } from "@/lib/mikrotik/internet-providers";
import { detectRouterModel, type DetectedRouter } from "@/lib/mikrotik/device-detect";
import { startDualWanAfterAutoSetup } from "@/lib/mikrotik/dualwan-actions";
import { STARLINK_PAIRS, starlinkPair, type DualWanForm } from "@/lib/mikrotik/dualwan-defaults";
import { getSerialUnlockStatus } from "@/lib/mikrotik/serial-unlock-actions";
import SerialUnlockRequestModal from "@/components/mikrotik/SerialUnlockRequestModal";
import RouterReconnecting from "./RouterReconnecting";
import ConfigAuditBanner from "./ConfigAuditBanner";
import { formatElapsed, summarizeSetupLog, PORTAL_LABEL } from "./setup-log";
import MikhmonCloudOutcome from "./MikhmonCloudOutcome";
import {
  classForPrefix,
  CLASS_DEFAULT_PREFIX,
  CLASS_PREFIX_OPTIONS,
  GATEWAY_IP_PRESETS,
} from "@/lib/net/subnet";
import { useTr } from "@/lib/i18n/phrases/client";
import type { Tr } from "@/lib/i18n/phrases/translate";

// Même clé que l'étape 3 : c'est elle qui écrit l'instantané avant le
// checkout, c'est ici qu'on le lit au retour.
type Snapshot = AutoSetupSnapshot;

type Phase = "checking" | "no-snapshot" | "denied" | "running" | "done";
type Waiting = "awaiting_payment" | "awaiting_admin" | "queued" | "waiting_router";

type RunResult = {
  success?: boolean;
  error?: string;
  log?: string[];
  firmwareUpdating?: boolean;
  message?: string;
  containerPending?: boolean;
  serialLocked?: boolean;
  serial?: string | null;
};

// L'attente peut durer (accord du super-admin, routeur éteint) : rapide la
// première minute, le temps d'un webhook, puis espacée.
const WAIT_FAST_MS = 5000;
const WAIT_SLOW_MS = 20_000;
const WAIT_FAST_COUNT = 12;
// Le routeur coupe quelques secondes après la fin : l'interroger avant ferait
// croire qu'il est déjà revenu.
const REBOOT_GRACE_MS = 40_000;

/** Ce qu'on attend, et ce que l'utilisateur a à faire : rien. */
const WAITING: Record<Waiting, { title: string; text: string }> = {
  awaiting_payment: {
    title: "Paiement en attente de confirmation",
    text: "Votre configuration est enregistrée. L'installation démarre toute seule dès que le paiement est confirmé. Si vous avez annulé le paiement, revenez à l'étape précédente.",
  },
  awaiting_admin: {
    title: "En attente de l'accord de l'administrateur",
    text: "Votre configuration est enregistrée et votre demande est transmise. Dès l'accord de l'administrateur, l'installation démarre toute seule. Vous n'avez rien à recommencer.",
  },
  queued: {
    title: "L'installation va démarrer",
    text: "C'est accordé. Le serveur vérifie le routeur, puis lance l'installation.",
  },
  waiting_router: {
    title: "En attente du routeur",
    text: "Le routeur n'est pas joignable pour le moment. L'installation démarre ou reprend toute seule dès qu'il revient en ligne.",
  },
};

export default function AutoSetupInstallStep({
  onBack,
  routerId,
  hotspotBridge,
  savedHotspotNames,
  embedded = false,
}: {
  /** Montré dans l'assistant de l'Atelier, qui a déjà son titre d'étape. */
  embedded?: boolean;
  onBack: () => void;
  routerId: string;
  hotspotBridge: { gatewayIp: string; subnetBits: number } | null;
  savedHotspotNames: { serverName: string | null };
}) {
  const tr = useTr();
  const [phase, setPhase] = useState<Phase>("checking");
  // Les paramètres lus dans l'instantané sont gardés pour être AFFICHÉS
  // pendant l'installation : l'attente montre ce qui est en train d'être posé.
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  // Étape que le serveur est en train d'appliquer (null avant le premier sondage).
  const [currentStep, setCurrentStep] = useState<string | null>(null);
  const [detected, setDetected] = useState<DetectedRouter | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [dualStatus, setDualStatus] = useState<
    | { phase: "running"; cas: DualWanForm["cas"] }
    | { phase: "started"; cas: DualWanForm["cas"] }
    | { phase: "error"; message: string; cas: DualWanForm["cas"] }
    | null
  >(null);
  const [waiting, setWaiting] = useState<Waiting>("awaiting_payment");
  // Partage de charge à lancer d'ici, dès que le routeur répond.
  const [dualTodo, setDualTodo] = useState<DualWanForm["cas"] | null>(null);
  const [unlockModal, setUnlockModal] = useState<{
    serial: string;
    latestStatus: string | null;
  } | null>(null);

  // Retour du routeur après le redémarrage final, et délai avant de l'interroger.
  const [routerBack, setRouterBack] = useState(false);
  const [graceMs, setGraceMs] = useState(0);

  const persistKey = `slh:autosetup:${routerId}`;
  const startedRef = useRef(false);

  // Réseau du hotspot : dérivé du bridge de l'étape 2 (même règle que
  // l'étape 3 — l'étape 2 reste la seule source de vérité).
  const savedPrefixBits = hotspotBridge?.subnetBits ?? 24;
  const initialClass = classForPrefix(savedPrefixBits);
  const hotspotAddress =
    hotspotBridge?.gatewayIp && hotspotBridge.gatewayIp !== "Not configured"
      ? hotspotBridge.gatewayIp
      : GATEWAY_IP_PRESETS[0];
  const hotspotPrefixBits = CLASS_PREFIX_OPTIONS[initialClass].includes(savedPrefixBits)
    ? savedPrefixBits
    : CLASS_DEFAULT_PREFIX[initialClass];

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    let cancelled = false;
    let recheckTimer: number | null = null;

    function readSnapshot(): Snapshot | null {
      try {
        const raw = sessionStorage.getItem(persistKey);
        return raw ? (JSON.parse(raw) as Snapshot) : null;
      } catch {
        return null;
      }
    }

    function clearSnapshot() {
      try {
        sessionStorage.removeItem(persistKey);
      } catch {
        /* best-effort */
      }
    }

    async function launch(snapshot: Snapshot, device: DetectedRouter | null) {
      if (cancelled) return;
      setStartedAt(Date.now());
      setFinishedAt(null);
      setPhase("running");
      const res = await startAutoSetupJob(
        routerId,
        setupOptions(snapshot, { hotspotAddress, hotspotPrefixBits, serverName: savedHotspotNames.serverName }, device),
        snapshot.internetProvider,
      );
      if (cancelled) return;

      // Verrou serveur : autorisation expirée/consommée entre-temps → on
      // repasse en attente de paiement plutôt qu'en erreur brute.
      if ("needsAuthorization" in res && res.needsAuthorization) {
        waitForServer(snapshot, device);
        return;
      }
      if (!("jobId" in res) || !res.jobId) {
        finish(snapshot, { error: "error" in res ? res.error : tr("Lancement impossible.") });
        return;
      }
      try {
        sessionStorage.setItem(persistKey, JSON.stringify({ ...snapshot, jobId: res.jobId }));
      } catch {
        /* best-effort */
      }
      setCurrentStep("connect");
      void pollJob(res.jobId, snapshot, device);
    }

    // L'installation tourne sur le serveur (job asynchrone) : on relit son
    // avancement toutes les 2 s. Recharger la page ne l'interrompt pas — au
    // retour, startAutoSetupJob renvoie le même job et le suivi reprend.
    async function pollJob(jobId: string, snapshot: Snapshot, device: DetectedRouter | null, byServer = false) {
      const out = await followAutoSetupJob<RunResult & { needsAuthorization?: boolean }>(jobId, {
        onStep: (step) => {
          setCurrentStep(step);
          // Vu en cours : le redémarrage final est encore à venir.
          setGraceMs(REBOOT_GRACE_MS);
        },
        isCancelled: () => cancelled,
      });
      if (out.kind === "cancelled") return;
      if (byServer && out.kind === "stale") return waitForServer(snapshot, device, jobId);
      if (out.kind === "lost") return finish(snapshot, { error: JOB_LOST_MESSAGE });
      if (out.kind === "stale") return finish(snapshot, { error: JOB_STALE_MESSAGE });
      if (out.result?.needsAuthorization) return waitForServer(snapshot, device);
      // Lancée par le serveur : après une mise à jour RouterOS ou une coupure, il
      // reprend lui-même, sans nouveau clic.
      const resumes =
        byServer && nextInstallStep({ status: "error", error: out.error, result: out.result }, false, 0, false).status === "waiting_router";
      if (resumes) return waitForServer(snapshot, device, jobId);
      return finish(snapshot, out.result ?? { error: out.error ?? tr("Cause inconnue.") }, byServer);
    }

    async function finish(snapshot: Snapshot, res: RunResult, byServer = false) {
      if (cancelled) return;

      setResult(res);
      setFinishedAt(Date.now());
      setPhase("done");
      if (!res?.success) return;

      clearSnapshot();

      // Partage de charge : posé une fois le routeur revenu de son redémarrage.
      // Le serveur s'en occupe quand c'est lui qui a installé.
      if (snapshot.wanMode === "dual" && !byServer) {
        setDualTodo(STARLINK_PAIRS.find((p) => p.cas === snapshot.starlinkCas)?.cas ?? "cas1");
      }
    }

    // Tout ce qui dépend d'autre chose que ce navigateur : paiement, accord,
    // retour du routeur. Le serveur décide et installe ; l'écran suit.
    function waitForServer(snapshot: Snapshot, device: DetectedRouter | null, doneJobId?: string) {
      if (cancelled) return;
      setPhase("denied");
      let count = 0;
      const check = async () => {
        const p = await getAutoSetupProgress(routerId).catch(() => null);
        if (cancelled) return;
        if (p?.jobId && p.jobId !== doneJobId && (p.state === "installing" || p.state === "verifying" || p.state === "completed")) {
          setPhase("running");
          setStartedAt(p.jobAt ?? Date.now());
          return void pollJob(p.jobId, snapshot, device, true);
        }
        if (p?.state === "failed") return void finish(snapshot, { error: p.error ?? tr("Cause inconnue.") });
        if (p?.state === "rejected") return void finish(snapshot, { error: p.error ? tr("Votre demande a été refusée : {0}", [p.error]) : tr("Votre demande a été refusée. Vérifiez le paiement puis réessayez.") });
        if (p?.state === "awaiting_payment" || p?.state === "awaiting_admin" || p?.state === "queued" || p?.state === "waiting_router") {
          setWaiting(p.state);
        } else if (p?.state === "installing") {
          setWaiting("queued"); // tâche précédente finie, le serveur prépare la suite
        } else if (!p?.state) {
          // Demande d'avant l'installation autonome : débloquée ici, comme avant.
          const g = await getAutoSetupGateStatus(routerId).catch(() => null);
          if (cancelled) return;
          if (g?.superadmin || g?.authorized) return void launch(snapshot, device);
        }
        count += 1;
        recheckTimer = window.setTimeout(() => void check(), count < WAIT_FAST_COUNT ? WAIT_FAST_MS : WAIT_SLOW_MS);
      };
      void check();
    }

    async function boot() {
      const local = readSnapshot();
      const progress = await getAutoSetupProgress(routerId).catch(() => null);
      if (cancelled) return;
      // Autre appareil, onglet fermé : les réglages gardés par le serveur.
      const snapshot = local?.hotspotName?.trim() ? local : (progress?.setup ?? local);
      setSnap(snapshot);
      const state = progress?.state;
      const over = state === "completed" || state === "failed" || state === "rejected";
      // Une fois finie, elle ne masque pas un « Lancer » cliqué depuis.
      const relaunched = !!local?.confirmedAt && local.confirmedAt > (progress?.jobAt ?? 0);
      if (snapshot && state && (over ? !relaunched && !local?.jobId : true)) {
        const seen = detectRouterModel(routerId).catch(() => null);
        void seen.then((d) => !cancelled && setDetected(d?.detected ?? null));
        return waitForServer(snapshot, null);
      }
      // Installation déjà lancée (page rechargée pendant ou après) : on la
      // suit, on n'en relance pas une seconde.
      const jobId =
        snapshot?.jobId ??
        (snapshot?.hotspotName?.trim()
          ? null
          : await getRecentAutoSetupJob(routerId).catch(() => null));
      if (cancelled) return;
      if (jobId) {
        setPhase("running");
        const [detection] = await Promise.all([
          detectRouterModel(routerId).catch(() => null),
          pollJob(jobId, snapshot ?? {}, null),
        ]);
        if (!cancelled) setDetected(detection?.detected ?? null);
        return;
      }
      // Rien à installer : retour dans un autre onglet/navigateur, ou étape 3
      // jamais passée. On ne lance JAMAIS une config par défaut en silence.
      if (!snapshot || !snapshot.hotspotName?.trim() || !hotspotBridge) {
        setPhase("no-snapshot");
        return;
      }
      const [detection, gate] = await Promise.all([
        detectRouterModel(routerId),
        getAutoSetupGateStatus(routerId),
      ]);
      if (cancelled) return;
      const device = detection?.detected ?? null;
      setDetected(device);
      if (!gate.superadmin && !gate.authorized) {
        waitForServer(snapshot, device);
        return;
      }
      await launch(snapshot, device);
    }

    void boot();

    return () => {
      cancelled = true;
      // Remonté aussitôt (mode strict) : sans ça, l'écran se croyait déjà lancé et
      // restait sur « Confirmation du paiement ». Le serveur rend le même job.
      startedRef.current = false;
      if (recheckTimer !== null) window.clearTimeout(recheckTimer);
    };
    // routerId/hotspotBridge stables pour la durée de vie du composant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId]);

  async function launchDualWan(cas: DualWanForm["cas"]) {
    setDualTodo(null);
    setDualStatus({ phase: "running", cas });
    const dw = await startDualWanAfterAutoSetup(routerId, cas).catch(() => ({ error: "Connexion interrompue." }));
    setDualStatus("error" in dw ? { phase: "error", message: dw.error ?? "cause inconnue.", cas } : { phase: "started", cas });
  }

  const archSupportsContainers = detected?.supportsContainers ?? true;
  const hasWifi = detected?.hasWifi ?? true;
  const mikhmonIncluded = archSupportsContainers && !snap?.skipMikhmon;
  const installCaptivePortal = snap?.installCaptivePortal !== false;
  const summary = summarizeSetupLog(result?.log);
  const succeeded = phase === "done" && Boolean(result?.success);
  const failed = phase === "done" && Boolean(result?.error);

  const now = useTicker(phase === "running");
  const elapsed =
    startedAt === null ? null : formatElapsed(((finishedAt ?? now) - startedAt) / 1000);


  const plan = snap
    ? buildPlan(tr, snap, {
        gateway: `${hotspotAddress}/${hotspotPrefixBits}`,
        hasWifi,
        mikhmonIncluded,
        installCaptivePortal,
      })
    : [];
  // État de chaque étape : réel pendant l'installation (étape relue sur le
  // serveur), tout vert après un succès, la dernière étape atteinte en rouge
  // après un échec.
  const stateOf = (key: string): StepState => {
    if (succeeded) return key === "portal" && summary.failures.some((f) => f.label === PORTAL_LABEL) ? "fail" : "ok";
    if (!isEngineStep(key)) return "pending";
    const s = stepStatus(key, currentStep);
    if (failed) return s === "done" ? "ok" : s === "active" ? "fail" : "pending";
    if (phase !== "running") return "pending";
    return s === "done" ? "ok" : s === "active" ? "busy" : "pending";
  };
  const activeIndex = plan.findIndex((p) => stateOf(p.key) === "busy");
  const doneCount = plan.filter((p) => stateOf(p.key) === "ok").length;
  const routerLabel = detected?.boardName ?? tr("Routeur");
  const dualPair = snap?.wanMode === "dual" ? starlinkPair(snap.starlinkCas ?? "cas1") : null;

  /* Rien à remplir ici : Noura annonce le départ, l'arrivée et l'échec. */
  useFormulaireNoura({
    etape: `Étape 4 sur 4 : installation (${succeeded ? "terminée" : failed ? "arrêtée" : phase === "running" ? "en cours" : phase === "checking" ? "en cours" : phase === "denied" ? "en attente" : "rien à installer"})`,
    bienvenue: succeeded
      ? "C'est terminé, votre hotspot est installé. Le routeur redémarre : attendez deux minutes, puis testez le Wi-Fi avec un téléphone."
      : failed
        ? "L'installation s'est arrêtée avant la fin. Voulez-vous que je regarde pourquoi ?"
        : phase === "denied"
          ? WAITING[waiting].text
          : phase === "no-snapshot"
            ? "Je ne retrouve pas vos réglages. Revenez à l'étape 3, vérifiez-les, puis relancez."
            : "L'installation est lancée. Comptez quelques minutes, je vous préviens à la fin. Vous pouvez me poser vos questions en attendant.",
    etat: result?.serialLocked
      ? "Refusé : le numéro de série de ce routeur est verrouillé ; bouton de demande de déblocage à l'écran."
      : result?.error
        ? `Erreur : ${result.error}`
        : activeIndex >= 0
          ? `Étape ${activeIndex + 1} sur ${plan.length} : ${plan[activeIndex].title}`
          : undefined,
    champs: [],
  });

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      className="btn btn-md btn-outline"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      {tr("Retour à la configuration")}
    </button>
  );

  return (
    <div className={embedded ? undefined : "mt-6 sm:mt-8"}>
      <h2 className="text-lg font-semibold tracking-tight text-ink">{embedded ? tr("Installation") : tr("Étape 4 : Installation")}</h2>
      <p className="mt-1 max-w-3xl text-sm text-ink-soft">
        {tr("La configuration saisie à l'étape précédente s'installe automatiquement sur le routeur dès que le paiement est confirmé.")}
      </p>

      {phase === "no-snapshot" ? (
        <div className="terminal-pluie mt-5 flex flex-col gap-4 p-4 sm:p-6">
          <div role="alert" className="flex gap-3 rounded-xl border border-warn/30 bg-warn-soft p-4">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
            <div>
              <p className="text-sm font-semibold text-warn">{tr("Aucune configuration en attente.")}</p>
              <p className="mt-1 text-sm text-ink-soft">
                {tr("Les paramètres saisis à l'étape 3 sont introuvables dans ce navigateur (retour de paiement dans un autre onglet, ou étape jamais remplie), et aucune installation récente n'est enregistrée pour ce routeur. Revenez à la configuration, vérifiez le récapitulatif et relancez.")}
              </p>
            </div>
          </div>
          <div>{backButton}</div>
        </div>
      ) : (
        <div className="terminal-pluie mt-5">
          <div className="reperes relative grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            {/* ── État : une seule zone dit où l'on en est ───── */}
            <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0">
                    <p
                      className={`pixel text-balance text-[2.25rem] leading-[0.95] sm:text-[2.75rem] ${failed ? "text-err" : "text-brand-deep"}`}
                      aria-live="polite"
                    >
                      {phase === "checking" && tr("Vérification du paiement et du routeur")}
                      {phase === "denied" && tr(WAITING[waiting].title)}
                      {phase === "running" && tr("Installation en cours")}
                      {succeeded && tr("Configuration appliquée")}
                      {failed && tr("L’installation s’est arrêtée")}
                      {phase === "done" && !result?.success && !result?.error && tr("Installation interrompue")}
                    </p>
                    <p className="mt-2 text-sm text-ink-soft">
                      {succeeded
                        ? result?.containerPending
                          ? tr("{0} · MikHmon termine son téléchargement", [routerLabel])
                          : routerBack
                            ? tr("{0} · de nouveau en ligne", [routerLabel])
                            : tr("{0} redémarre · portail joignable dans ~1 min", [routerLabel])
                        : routerLabel}
                    </p>
                  </div>
                {elapsed && (
                  <span className="pixel inline-flex items-center gap-2 text-[1.75rem] leading-none text-ink">
                    <Clock aria-hidden="true" className="h-4 w-4 text-ink-soft" />
                    {phase === "running" ? elapsed : tr("en {0}", [elapsed])}
                    <span className="sr-only">{phase === "running" ? tr(" écoulées") : ""}</span>
                  </span>
                )}
              </div>

              {phase === "running" && (
                <>
                  <div
                    role="progressbar"
                    aria-label={tr("Avancement de l'installation")}
                    aria-valuemin={0}
                    aria-valuemax={plan.length}
                    aria-valuenow={doneCount}
                    aria-valuetext={
                      activeIndex >= 0
                        ? tr("Étape {0} sur {1} : {2}", [activeIndex + 1, plan.length, plan[activeIndex].title])
                        : tr("Démarrage")
                    }
                    className="mt-auto flex gap-1"
                  >
                    {plan.map((p) => {
                      const st = stateOf(p.key);
                      return (
                        <span
                          key={p.key}
                          className={`h-3 flex-1 border ${
                            st === "ok"
                              ? "border-brand bg-brand"
                              : st === "busy"
                                ? "animate-pulse border-brand-deep bg-brand-deep motion-reduce:animate-none"
                                : "border-line"
                          }`}
                        />
                      );
                    })}
                  </div>
                  <p className="flex flex-col gap-1.5 text-sm text-ink-soft">
                    <span className="text-base font-semibold text-ink" aria-live="polite">
                      {activeIndex >= 0
                        ? tr("Étape {0} sur {1} · {2}", [activeIndex + 1, plan.length, plan[activeIndex].title])
                        : tr("Démarrage…")}
                    </span>
                    <span>
                      {tr("Vous pouvez recharger la page : l'installation continue sur le serveur.")}
                    </span>
                  </p>
                </>
              )}

              {phase === "checking" && (
                <ul className="mt-auto flex flex-col gap-2 text-sm">
                  <li className="flex items-center gap-3">
                    <StepIcon state={snap ? "ok" : "busy"} />
                    {snap ? tr("Paramètres de l’étape 3 retrouvés") : tr("Recherche de l’installation…")}
                  </li>
                  <li className="flex items-center gap-3">
                    <StepIcon state="busy" />
                    {tr("Lecture du modèle de routeur…")}
                  </li>
                  <li className="flex items-center gap-3">
                    <StepIcon state="busy" />
                    {tr("Confirmation du paiement…")}
                  </li>
                </ul>
              )}

              {phase === "denied" && (
                <div className="rounded-xl border border-warn/30 bg-warn-soft p-4">
                  <p className="text-sm font-semibold text-warn">{tr("Vous pouvez fermer cette page.")}</p>
                  <p className="mt-1 text-sm text-ink-soft">{tr(WAITING[waiting].text)}</p>
                </div>
              )}

              {failed && (
                <div role="alert" className="flex gap-3 rounded-xl border border-err/30 bg-err-soft p-4">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-err" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-err">{tr(result?.error)}</p>
                    {result?.serialLocked && result.serial && (
                      <button
                        type="button"
                        onClick={async () => {
                          const serial = result.serial!;
                          const status = await getSerialUnlockStatus(serial).catch(() => ({
                            latestStatus: null,
                          }));
                          setUnlockModal({ serial, latestStatus: status.latestStatus });
                        }}
                        className="btn btn-sm btn-secondary mt-3"
                      >
                        {tr("Demander le déblocage")}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {succeeded && !routerBack && (
                <RouterReconnecting
                  routerId={routerId}
                  routerName={routerLabel}
                  delayMs={graceMs}
                  onOnline={() => {
                    setRouterBack(true);
                    if (dualTodo) void launchDualWan(dualTodo);
                  }}
                />
              )}

              {succeeded && routerBack && !result?.firmwareUpdating && <WinboxPasswordCard routerId={routerId} />}

              {phase === "done" && result?.firmwareUpdating && (
                <p className="rounded-xl border border-info/30 bg-info-soft p-4 text-sm text-info">
                  {tr(result.message)}
                </p>
              )}

              {phase === "done" && summary.failures.length > 0 && (
                <div className="rounded-xl border border-warn/30 bg-warn-soft p-4">
                  <p className="text-sm font-semibold text-warn">
                    {summary.failures.length === 1
                      ? tr("1 point à vérifier")
                      : tr("{0} points à vérifier", [summary.failures.length])}
                  </p>
                  <ul className="mt-2 flex flex-col gap-1.5 text-sm text-ink-soft">
                    {summary.failures.map((f, i) => (
                      <li key={i}>
                        <span className="font-semibold text-ink">{tr(f.label)}</span> : {tr(f.message)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <PluieInstallation
              className="h-56 border-t border-line lg:h-auto lg:min-h-[23rem] lg:border-l lg:border-t-0"
              anime={phase !== "done"}
              colonnes={plan.map((p) => ({
                key: p.key,
                state: stateOf(p.key),
                value: p.facts.find((f) => f.mono)?.value ?? p.title,
              }))}
            />
          </div>

          <div className="grid items-start border-t border-line lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="flex min-w-0 flex-col gap-6 p-4 sm:p-6">
            {/* ── Le plan : chaque étape avec les valeurs qu'elle pose ──── */}
            {plan.length > 0 && (
              <div>
                <h3 className="sr-only">{tr("Ce qui s'installe")}</h3>
                <ol className="flex flex-col">
                  {plan.map((step, i) => (
                    <li key={step.key} className="relative flex gap-4 pb-5 last:pb-0">
                      {i < plan.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-[8.5px] top-6 w-px bg-line"
                        />
                      )}
                      <span className="relative mt-0.5">
                        <StepIcon state={stateOf(step.key)} />
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                            <step.icon aria-hidden="true" className="h-4 w-4 text-brand-deep" />
                            {tr(step.title)}
                          </span>
                          <span className="text-xs text-ink-soft">{tr(step.hint)}</span>
                        </div>
                        {step.facts.length > 0 && (
                          <dl className="flex flex-wrap gap-x-6 gap-y-1">
                            {step.facts.map((f) => (
                              <div
                                key={f.label}
                                className="flex max-w-full items-baseline gap-2 text-sm"
                              >
                                <dt className="text-ink-soft">{tr(f.label)}</dt>
                                <dd className={`truncate font-semibold text-brand-deep ${f.mono ? "font-mono" : ""}`}>
                                  {f.value}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {step.packages && (
                          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
                            {step.packages.map((p, j) => (
                              <li
                                key={`${p.name}-${j}`}
                                className="flex flex-col rounded-lg border border-line px-2.5 py-2 text-[13px]"
                              >
                                <span className="font-semibold text-ink">{p.name}</span>
                                <span className="tabular-nums text-ink">
                                  {p.price > 0 ? `${p.price.toLocaleString(tr.locale)} XOF` : tr("Gratuit")}
                                </span>
                                {p.speed && <span className="text-xs text-ink-soft">{p.speed}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* Sur une carte sans conteneur, le parcours ne se termine pas à
                l'auto-setup : son MikHmon reste à créer, sur le relais. */}
            {phase === "done" && result?.success && !archSupportsContainers && (
              <MikhmonCloudOutcome routerId={routerId} />
            )}

            {succeeded && routerBack && (
              <div>
                <p className="mb-2 text-xs font-medium text-ink-soft">
                  {tr("Vérification en direct sur le routeur :")}
                </p>
                <ConfigAuditBanner routerId={routerId} />
              </div>
            )}

            {phase === "done" && result?.log && result.log.length > 0 && (
              <details className="group rounded-xl border border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-ink">
                  {tr("Journal technique · ")}{result.log.length}{tr(" lignes")}
                  <span className="text-xs font-medium text-ink-soft">{tr("pour le support")}</span>
                </summary>
                <ul className="max-h-64 space-y-0.5 overflow-y-auto border-t border-line-soft px-4 py-3 font-mono text-xs text-ink-soft">
                  {result.log.map((line, i) => (
                    <li key={i} className={line.startsWith("FAIL") ? "text-err" : undefined}>
                      {line}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <aside className="flex h-full flex-col gap-6 border-t border-line p-4 sm:p-6 lg:border-l lg:border-t-0">
            {succeeded && (
              <section className="flex flex-col gap-2">
                <h3 className="mb-1 text-sm font-semibold text-ink">{tr("Et maintenant")}</h3>
                <Link
                  href={`/admin/router/${routerId}`}
                  className="btn btn-md btn-primary"
                >
                  {tr("Ouvrir la fiche du routeur")}
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link
                  href="/admin/vouchers"
                  className="btn btn-md btn-outline"
                >
                  {tr("Générer des tickets")}
                </Link>
              </section>
            )}

            {/* Double WAN : annoncé AVANT (il fait partie de ce qui a été
                payé), puis suivi une fois enchaîné après le hotspot. */}
            {dualPair && (
              <section className="flex flex-col gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Split aria-hidden="true" className="h-4 w-4 text-brand-deep" />
                  {dualStatus ? tr("Partage de charge") : tr("Ensuite, automatiquement : partage de charge").replace(" :", "\u00a0:")}
                </h3>
                <p className="text-xs text-ink-soft">
                  {tr(dualPair.label)}{tr(" · répartition ")}{tr(dualPair.ratio)}
                </p>
                {!dualStatus && !failed && (
                  <p className="text-sm text-ink-soft">{tr("Démarre dès que le routeur est revenu en ligne.")}{dualTodo ? ` ${tr("Gardez cette page ouverte.")}` : ""}</p>
                )}
                {dualStatus?.phase === "running" && (
                  <p className="flex items-center gap-2 text-sm text-ink-soft">
                    <StepIcon state="busy" />
                    {tr("Envoi du partage de charge au routeur…")}
                  </p>
                )}
                {dualStatus?.phase === "started" && (
                  <p className="text-sm text-ink-soft">
                    <span className="font-semibold text-ok">{tr("Partage de charge lancé.")}</span>{tr(" Suivez son application dans la fiche routeur, onglet")}{" "}
                    <Link href={`/admin/router/${routerId}?tab=multiwan`} className="font-semibold text-brand-deep underline">
                      {tr("Partage de charge")}
                    </Link>
                    .
                  </p>
                )}
                {dualStatus?.phase === "error" && (
                  <p className="text-sm text-warn">
                    {tr("Le partage de charge n'a pas pu démarrer automatiquement : ")}{tr(dualStatus.message)}{" "}
                    {tr("Vous pourrez le lancer depuis la fiche routeur, onglet")}{" "}
                    <Link href={`/admin/router/${routerId}?tab=multiwan`} className="font-semibold underline">
                      {tr("Partage de charge")}
                    </Link>
                    .
                  </p>
                )}
              </section>
            )}

            {(phase === "running" || phase === "checking") && (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-ink">{tr("Pendant l'attente")}</h3>
                <p className="text-sm text-ink-soft">
                  {tr("Rien à faire de votre côté. Une coupure du Wi-Fi est normale quand le routeur redémarre à la fin.")}
                </p>
              </section>
            )}

            {failed && (
              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-ink">{tr("Que faire")}</h3>
                <p className="text-sm text-ink-soft">
                  {tr("Corrigez le point signalé à l'étape concernée, puis relancez. Le journal technique ci-contre aide le support à diagnostiquer.")}
                </p>
                {backButton}
              </section>
            )}

            {(phase === "denied" || (phase === "done" && !failed)) && <div>{backButton}</div>}
          </aside>
          </div>
        </div>
      )}

      {unlockModal && (
        <SerialUnlockRequestModal
          open
          serial={unlockModal.serial}
          routerId={routerId}
          latestStatus={unlockModal.latestStatus}
          onClose={() => setUnlockModal(null)}
        />
      )}
    </div>
  );
}

/* ── Plan d'installation ─────────────────────────────────────────────────── */

type StepState = "ok" | "pending" | "busy" | "fail";

const isEngineStep = (key: string): key is AutoSetupStep => stepIndex(key) >= 0;

type PlanStep = {
  key: string;
  icon: LucideIcon;
  title: string;
  hint: string;
  facts: { label: string; value: string; mono?: boolean }[];
  packages?: { name: string; price: number; speed: string | null }[];
};

/** Les étapes que provisionHotspotStack déroule, chacune avec les valeurs
 * saisies qu'elle pose. Seules les étapes réellement demandées apparaissent :
 * pas de ligne Wi-Fi sur une carte filaire, pas de portail s'il est décoché. */
function buildPlan(
  tr: Tr, snap: Snapshot,
  o: { gateway: string; hasWifi: boolean; mikhmonIncluded: boolean; installCaptivePortal: boolean },
): PlanStep[] {
  const fact = (label: string, value: string | undefined | null, mono = false) =>
    value?.trim() ? [{ label, value: value.trim(), mono }] : [];
  const packages = (snap.customProfileMeta ?? []).map((p) => ({
    name: p.name,
    price: p.priceCents,
    speed:
      p.downloadMbps && p.uploadMbps ? `↓ ${p.downloadMbps} / ↑ ${p.uploadMbps} Mbit/s` : null,
  }));
  const vendors = snap.portalVendors?.filter((v) => v.name.trim()).length ?? 0;
  const ssid = snap.ssid?.trim();

  // Même ordre que le moteur (AUTOSETUP_STEPS) : la barre avance de gauche à droite.
  const steps: (PlanStep | false)[] = [
    {
      key: "connect",
      icon: Plug,
      title: tr("Connexion et vérifications"),
      hint: "Firmware · port WAN",
      facts: fact(tr("Fournisseur internet"), tr(internetProvider(snap.internetProvider)?.name ?? "")),
    },
    o.hasWifi &&
      Boolean(ssid) && {
        key: "wifi",
        icon: Wifi,
        title: "Wi-Fi",
        hint: tr("Réseau diffusé"),
        facts: fact(tr("SSID"), ssid, true),
      },
    {
      key: "network",
      icon: Network,
      title: tr("Réseau du hotspot"),
      hint: "Bridge · adresses · DHCP",
      facts: [...fact(tr("Nom"), snap.hotspotName), ...fact(tr("Passerelle"), o.gateway, true)],
    },
    {
      key: "hotspot",
      icon: Server,
      title: tr("Serveur hotspot"),
      hint: "Profil · walled-garden",
      facts: [...fact(tr("DNS"), snap.dnsName, true), ...fact(tr("Admin portail"), snap.adminPortalUser, true)],
    },
    {
      key: "portal",
      icon: RouterIcon,
      title: o.installCaptivePortal ? tr("Portail captif") : tr("Page de connexion RouterOS"),
      hint: o.installCaptivePortal ? (snap.selectedTemplateName ?? tr("Portail par défaut")) : tr("Sans portail SafeLinkHub"),
      facts: o.installCaptivePortal
        ? [
            ...fact(tr("WhatsApp"), snap.portalSupportWhatsapp),
            ...fact(tr("Téléphone"), snap.portalSupportPhone),
            ...(vendors > 0 ? [{ label: tr("Points de vente"), value: String(vendors) }] : []),
          ]
        : [],
    },
    {
      key: "firewall",
      icon: ShieldCheck,
      title: tr("NAT et pare-feu"),
      hint: tr("Accès Internet · protections WAN"),
      facts: [],
    },
    o.mikhmonIncluded && {
      key: "mikhmon",
      icon: Box,
      title: "MikHmon",
      hint: tr("Conteneur"),
      facts: [{ label: tr("Interface demandée"), value: mikhmonModel(snap.mikhmonModel).label }, { label: tr("Stockage"), value: snap.hasUsbStorage ? tr("Clé USB") : tr("Mémoire interne") }],
    },
    packages.length > 0 && {
      key: "packages",
      icon: Ticket,
      title: packages.length === 1 ? "1 forfait" : `${packages.length} forfaits`,
      hint: tr("Profils voucher et prix"),
      facts: [],
      packages,
    },
    {
      key: "reboot",
      icon: Power,
      title: tr("Redémarrage"),
      hint: tr("~1 min après la fin"),
      facts: [],
    },
  ];
  return steps.filter((s): s is PlanStep => Boolean(s));
}

function StepIcon({ state }: { state: StepState }) {
  const tr = useTr();
  if (state === "ok") {
    return (
      <span className="flex h-[18px] w-[18px] items-center justify-center bg-ok">
        <Check aria-hidden="true" className="h-3.5 w-3.5 text-paper" strokeWidth={3} />
        <span className="sr-only">{tr("Appliqué")}</span>
      </span>
    );
  }
  if (state === "fail") {
    return (
      <span className="flex h-[18px] w-[18px] items-center justify-center bg-err">
        <X aria-hidden="true" className="h-3.5 w-3.5 text-paper" strokeWidth={3} />
        <span className="sr-only">{tr("Échec à cette étape")}</span>
      </span>
    );
  }
  if (state === "busy") {
    return (
      <span
        aria-hidden="true"
        className="block h-[18px] w-[18px] shrink-0 animate-pulse border-2 border-brand-deep bg-brand motion-reduce:animate-none"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="block h-[18px] w-[18px] shrink-0 border border-line bg-paper"
    />
  );
}

/** Horloge d'une seconde, active seulement quand on l'affiche. */
function useTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}
