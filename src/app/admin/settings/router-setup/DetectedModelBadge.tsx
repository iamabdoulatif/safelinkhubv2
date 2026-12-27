"use client";

import { useState, useTransition, useEffect } from "react";
import { Check, ChevronDown, Copy, Cpu, RefreshCw, Unlock } from "lucide-react";
import { ButtonLoader } from "@/components/FancyLoader";
import {
  detectRouterModel,
  requestDeviceModeUnlock,
  type DetectedRouter,
} from "@/lib/mikrotik/device-detect";
import {
  architectureLabel,
  deploymentScenario,
  scenarioLabel,
} from "@/lib/mikrotik/device-catalog";
import { DEVICE_MODE_UNLOCK_COMMAND } from "@/lib/mikrotik/provisioning-commands";
import { useTr } from "@/lib/i18n/phrases/client";

export default function DetectedModelBadge({
  routerId,
  onDetected,
}: {
  routerId: string;
  onDetected?: (detected: DetectedRouter) => void;
}) {
  const tr = useTr();
  const [state, setState] = useState<
    { loading: true } | { loading: false; detected?: DetectedRouter; error?: string }
  >({ loading: true });
  const [refreshing, setRefreshing] = useState(false);

  function runDetection(onComplete?: () => void) {
    detectRouterModel(routerId).then((res) => {
      if (res?.error) {
        setState({ loading: false, error: res.error });
      } else if (res?.detected) {
        setState({ loading: false, detected: res.detected });
        onDetected?.(res.detected);
      }
      onComplete?.();
    });
  }

  useEffect(() => {
    runDetection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId]);

  // The admin often unlocks Container (or confirms mode=advanced) outside
  // this page — WinBox, SSH, a physical reset — then comes straight back
  // here without reloading. Without this, the "désactivé" chip stays
  // stuck on whatever was true when the page/step first mounted, which
  // reads as a bug even though it's just stale state. Quietly re-checks
  // every 15s (no spinner, so it doesn't flicker) so it self-heals.
  useEffect(() => {
    const interval = window.setInterval(() => runDetection(), 15000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId]);

  function refresh() {
    setRefreshing(true);
    runDetection(() => setRefreshing(false));
  }

  if (state.loading) {
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
        <ButtonLoader size="sm" color="currentColor" />
        {tr("Détection du modèle de routeur...")}
      </p>
    );
  }

  if (state.error || !state.detected) {
    return null;
  }

  const { detected } = state;
  const archLabel = detected.architecture
    ? architectureLabel(detected.architecture)
    : detected.architectureName || tr("architecture inconnue");

  // Container needs BOTH the hardware to support it AND the device-mode
  // "container" flag turned on — that flag is off by default in every mode
  // except ROSE, even on capable hardware.
  const needsUnlock =
    detected.supportsContainers &&
    detected.deviceMode !== null &&
    detected.deviceMode !== "rose" &&
    detected.containerFeatureEnabled === false;

  // Scénario de déploiement MikHmon dérivé du couple architecture + stockage
  // (même logique que le backend container-setup.ts, via deploymentScenario).
  const scenario = deploymentScenario({
    supportsContainers: detected.supportsContainers,
    hasUsbStorage: detected.hasUsbStorage,
    hasEmmcStorage: detected.hasEmmcStorage,
    hasLargeOnboardStorage: detected.hasLargeOnboardStorage,
  });

  return (
    <div className="mt-4 rounded-lg border border-line-soft bg-clay px-3 py-2 text-sm text-ink-soft">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
        <Cpu className="h-4 w-4 text-ink-soft" />
        <span>
          {tr("Modèle détecté : ")}<span className="font-medium text-ink">{detected.boardName || tr("inconnu")}</span>
          {" "}
          ({archLabel}{tr(", Wi-Fi")}{" "}
          {!detected.hasWifi ? tr("aucun (filaire)") : detected.dualBand ? tr("2,4 + 5 GHz") : tr("2,4 GHz seul")})
          {!detected.model && (
            <span className="text-warn">
              {" "}
              {tr("— absent du catalogue SafeLinkHub, mais les capacités ont été détectées directement sur l'appareil (fiable malgré tout).")}
            </span>
          )}
          {detected.hasUsbStorage && (
            <span className="text-ok">{tr(" · clé USB détectée")}</span>
          )}
        </span>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          title={tr("Revérifier l'état du routeur")}
          className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-soft hover:bg-clay hover:text-ink-soft disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-line-soft bg-paper px-2.5 py-1 text-xs font-medium text-ink">
          {tr("Scénario ")}{scenario} · {tr(scenarioLabel(scenario))}
        </span>
      </div>
      {scenario === 2 && (
        <p className="mt-1.5 text-xs text-ok">
          {tr("Ni clé USB ni disque interne : MikHmon sera installé sur la flash NAND interne et survivra au reboot (session conservée), sans clé USB.")}
        </p>
      )}
      {scenario === 3 && (
        <p className="mt-1.5 text-xs text-ok">
          {tr("Stockage interne détecté : MikHmon y sera installé et survivra au reboot, sans clé USB.")}
        </p>
      )}
      {scenario === 4 && (
        <p className="mt-1.5 text-xs text-ink-soft">
          {tr("Ce modèle ne supporte pas les conteneurs : MikHmon doit être hébergé sur un VPS externe. L'auto-setup configurera uniquement le hotspot.")}
        </p>
      )}

      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-ink-soft">
        <span>
          RouterOS {detected.routerosVersion || tr("version inconnue")}
          {detected.deviceMode && <>{tr(" · Mode : ")}{detected.deviceMode}</>}
          {detected.supportsContainers && detected.containerFeatureEnabled !== null && (
            <>
              {" "}
              {tr("· Container :")}{" "}
              {detected.containerFeatureEnabled && (
                <span className="text-ok">{tr("activé")}</span>
              )}
            </>
          )}
        </span>
        {detected.supportsContainers && detected.containerFeatureEnabled === false && (
          <button
            type="button"
            onClick={() => {
              try {
                navigator.clipboard?.writeText(
                  DEVICE_MODE_UNLOCK_COMMAND,
                );
              } catch {
                // clipboard can fail (older browser, no HTTPS, denied
                // permission) — the command is still shown below for the
                // admin to copy by hand, so this is non-fatal.
              }
              document
                .getElementById("device-mode-unlock")
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            className="flex items-center gap-1 rounded-full bg-clay px-2.5 py-1 text-xs font-semibold text-warn hover:bg-line-soft"
          >
            {tr("désactivé — copier la commande pour l'activer")}
            <ChevronDown className="h-3 w-3" />
          </button>
        )}
        {detected.supportsContainers && detected.containerFeatureEnabled === false && (
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            title={tr("Si vous avez déjà activé container=yes ailleurs (WinBox, SSH...), revérifiez ici plutôt que de recopier la commande.")}
            className="flex items-center gap-1 text-xs font-medium text-ink-soft hover:text-ink-soft disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            {tr("déjà activé ? revérifier")}
          </button>
        )}
      </p>

      {!detected.supportsContainers && (
        <p className="mt-2 text-warn">
          {tr("Cette architecture (")}{archLabel}{tr(") ne supporte pas RouterOS Container (réservé à ARM, ARM64 et Tile) — l'étape MikHmon sera automatiquement ignorée ; seul le hotspot/Wi-Fi sera configuré.")}
        </p>
      )}

      {detected.supportsContainers && detected.requiresUsbForContainer && !detected.hasUsbStorage && (
        <p className="mt-2 text-warn">
          {tr("Ce modèle nécessite une clé USB pour installer MikHmon (flash interne insuffisante) — aucune clé n'est détectée actuellement. Branchez-en une avant de lancer la configuration automatique.")}
        </p>
      )}

      {needsUnlock && <DeviceModeUnlock routerId={routerId} />}
    </div>
  );
}

function DeviceModeUnlock({ routerId }: { routerId: string }) {
  const tr = useTr();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ success?: boolean; message?: string; error?: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  function run() {
    setResult(null);
    startTransition(async () => {
      const res = await requestDeviceModeUnlock(routerId);
      setResult(res);
    });
  }

  function copyCommand() {
    navigator.clipboard.writeText(DEVICE_MODE_UNLOCK_COMMAND);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div id="device-mode-unlock" className="mt-2 rounded-lg bg-clay px-3 py-2 text-warn">
      <p className="font-medium">
        {tr("Container désactivé par le mode RouterOS — le matériel le supporte, mais la fonctionnalité est verrouillée par défaut (vrai pour tous les modes sauf ROSE).")}
      </p>
      <p className="mt-1">
        {tr("Le déverrouillage nécessite une ")}<span className="font-medium">{tr("confirmation physique")}</span>{tr(" : appuyer sur le bouton reset/mode de l'appareil, ou le débrancher/rebrancher, dans les 10 minutes suivant la demande. Aucun script — le nôtre ou un autre — ne peut contourner cette étape ; c'est une protection volontaire de MikroTik contre un déverrouillage à distance non autorisé.")}
      </p>

      <p className="mt-2 text-xs font-medium text-warn">
        {tr("Option 1 — coller cette commande vous-même dans le terminal Winbox/SSH :")}
      </p>
      <div className="relative mt-1">
        <pre className="code-block px-3 py-2 pr-10">
          {DEVICE_MODE_UNLOCK_COMMAND}
        </pre>
        <button
          type="button"
          onClick={copyCommand}
          title={tr("Copier la commande")}
          className="absolute right-1.5 top-1.5 rounded-lg bg-slate-deep-line p-1.5 text-white hover:bg-slate-deep-line"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>

      {result?.error && <p className="mt-2 text-err">{tr(result.error)}</p>}
      {result?.success && <p className="mt-2 text-ok">{tr(result.message)}</p>}

      <p className="mt-2 text-xs font-medium text-warn">
        {tr("Option 2 — laisser SafeLinkHub l'envoyer pour vous :")}
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={run}
        className="mt-1 flex items-center gap-2 rounded-lg bg-warn px-3 py-1.5 text-xs font-medium text-white hover:bg-ink disabled:opacity-60"
      >
        {pending ? <ButtonLoader size="xs" color="white" /> : <Unlock className="h-3.5 w-3.5" />}
        {pending ? tr("Envoi de la demande...") : tr("Envoyer la demande de déverrouillage")}
      </button>
      <p className="mt-1 text-xs text-warn">
        {tr("Dans les deux cas, la confirmation physique reste obligatoire. Une fois confirmé, le routeur redémarre seul — attendez ~1 minute, puis cliquez sur l'icône")}{" "}
        <RefreshCw className="inline h-3 w-3" />{tr(" en haut de cet encart pour revérifier l'état sans recharger toute la page.")}
      </p>
    </div>
  );
}
