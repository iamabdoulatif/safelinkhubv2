"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  CalendarX,
  ChartNoAxesColumn,
  ChevronDown,
  Clock,
  Gauge,
  Globe,
  Network,
  KeyRound,
  LayoutTemplate,
  Loader2,
  PackageOpen,
  Power,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Trash2,
  Undo2,
  Wifi,
  Zap,
} from "lucide-react";
import {
  deleteRouter,
  rebootRouterNow,
  repairRouterTicketDates,
  optimizeRouterWifi,
  optimizeRouterThroughput,
  reconfigureMikhmonSession,
  getMikhmonAdminCredentials,
  resetMikhmonAdminPassword,
  fixRouterMikhmonLocalAccess,
} from "@/lib/mikrotik/actions";
import { reinstallMikhmonContainer } from "@/lib/mikrotik/container-setup";
import { reposerPortailRouteur } from "@/lib/captive-templates/actions";
import { startSalesReportRepair } from "@/lib/mikrotik/accounting-repair-actions";
import { repairRouterClock, repairRouterNat } from "@/lib/mikrotik/router-settings-actions";
import { followJob } from "./follow-job";
import WifiCountryDialog from "./WifiCountryDialog";
import AccountingRepairDialog from "./AccountingRepairDialog";
import ExpiredTicketsDialog from "./ExpiredTicketsDialog";
import RouterDangerDialog from "../RouterDangerDialog";
import MikhmonCredentialsDialog from "./MikhmonCredentialsDialog";
import RouterOsDowngradeDialog from "./RouterOsDowngradeDialog";
import RouterUpdateDialog from "./RouterUpdateDialog";
import RouterResetDialog from "./RouterResetDialog";
import { useTr } from "@/lib/i18n/phrases/client";

/**
 * Entretien du routeur, dans l'onglet Santé : les gestes courants rangés par
 * domaine, chacun avec son dernier résultat sur sa ligne, puis la zone
 * sensible, repliée et à part. Ce qui casse passe toujours par un dialogue de
 * conséquences.
 */

type Result = { ok: boolean; text: string; at: string };
type Outcome = { error?: string | null; summary?: string } | undefined | null;

export default function MaintenancePanel({
  routerId,
  routerName,
  online,
  pays,
}: {
  routerId: string;
  routerName: string;
  /** Hors ligne, seul le retrait du parc reste possible : le reste parle au routeur. */
  online: boolean;
  /** Pays (ISO2) du propriétaire : présélection du pays Wi-Fi. */
  pays: string;
}) {
  const tr = useTr();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [dialog, setDialog] = useState<"update" | "downgrade" | "reset" | "reboot" | "reinstall" | "delete" | "mikhmon" | "expires" | "compta" | "pays" | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  /** Le routeur a une clé non ext4 : le prochain clic vaut accord pour l'effacer. */
  const [effacerCle, setEffacerCle] = useState(false);
  const [compteAdmin, setCompteAdmin] = useState(false);
  const [mikhmon, setMikhmon] = useState<{
    password: string | null;
    loading: boolean;
    resetting: boolean;
    error: string | null;
    success: string | null;
    revealed: boolean;
  }>({ password: null, loading: false, resetting: false, error: null, success: null, revealed: false });

  function run(key: string, task: () => Promise<Outcome>, okText: string) {
    setRunning(key);
    start(async () => {
      let out: Omit<Result, "at">;
      try {
        const res = await task();
        out = res?.error ? { ok: false, text: res.error } : { ok: true, text: res?.summary ?? okText };
      } catch {
        out = { ok: false, text: tr("L’opération a échoué. Réessayez.") };
      }
      const at = new Date().toLocaleTimeString(tr.locale, { hour: "2-digit", minute: "2-digit" });
      setResults((prev) => ({ ...prev, [key]: { ...out, at } }));
      setRunning(null);
      router.refresh();
    });
  }

  function openMikhmon() {
    setDialog("mikhmon");
    setMikhmon({ password: null, loading: true, resetting: false, error: null, success: null, revealed: false });
    void getMikhmonAdminCredentials(routerId).then((res) =>
      setMikhmon((m) => ({ ...m, loading: false, error: res?.error ?? null, password: res?.error ? null : res?.password ?? null })),
    );
  }

  function resetMikhmon() {
    setMikhmon((m) => ({ ...m, resetting: true, error: null, success: null }));
    void resetMikhmonAdminPassword(routerId).then((res) => {
      if (res?.error) return setMikhmon((m) => ({ ...m, resetting: false, error: res.error ?? null }));
      setMikhmon((m) => ({
        ...m,
        resetting: false,
        password: "1234",
        revealed: false,
        success: res?.summary ?? tr("Mot de passe MikHmon restauré à 1234."),
      }));
      router.refresh();
    });
  }

  function confirmDanger(admin?: { username: string; password: string }) {
    setDialogError(null);
    start(async () => {
      if (dialog === "delete") {
        const res = await deleteRouter(routerId);
        if (res?.error) return setDialogError(res.error);
        router.push("/admin/router");
        router.refresh();
        return;
      }
      const cle = dialog === "reboot" ? "reboot" : "reinstall";
      const res: { error?: string; summary?: string; usbToErase?: boolean; needsAdmin?: boolean } | undefined = await (cle === "reboot" ? rebootRouterNow(routerId, admin) : reinstallMikhmonContainer(routerId, effacerCle)).catch(() => ({
        error: tr("Réponse perdue. Regardez l'état du routeur avant de recommencer."),
      }));
      setEffacerCle(res?.usbToErase === true);
      setCompteAdmin(res?.needsAdmin === true);
      if (res?.error) return setDialogError(res.error);
      setDialog(null);
      const at = new Date().toLocaleTimeString(tr.locale, { hour: "2-digit", minute: "2-digit" });
      setResults((prev) => ({ ...prev, [cle]: { ok: true, text: res?.summary ?? tr("Réinstallation lancée."), at } }));
      router.refresh();
    });
  }

  const groups: { title: string; icon: typeof Gauge; actions: Action[] }[] = [
    {
      title: tr("Réseau"),
      icon: Wifi,
      actions: [
        {
          key: "reboot",
          icon: Power,
          label: tr("Redémarrer le routeur"),
          hint: tr("Wi-Fi coupé 2 à 5 minutes. Rien n'est effacé."),
          cta: tr("Redémarrer"),
          onClick: () => {
            setDialogError(null);
            setDialog("reboot");
          },
        },
        {
          key: "wifi",
          icon: Gauge,
          label: tr("Optimiser le Wi-Fi"),
          hint: tr("Un seul SSID, 5 GHz en 80 MHz, 2,4 GHz en 20 MHz."),
          onClick: () => run("wifi", () => optimizeRouterWifi(routerId), tr("Wi-Fi optimisé.")),
        },
        {
          key: "tune",
          icon: Zap,
          label: tr("Optimiser le débit"),
          hint: tr("Active Fasttrack, sans toucher au filtrage."),
          onClick: () => run("tune", () => optimizeRouterThroughput(routerId), tr("Débit optimisé.")),
        },
        {
          key: "nat",
          icon: Network,
          label: tr("Réparer le NAT"),
          hint: tr("Quand les clients sont connectés mais sans internet. Sans coupure."),
          onClick: () => run("nat", () => repairRouterNat(routerId), tr("NAT vérifié.")),
        },
        {
          key: "heure",
          icon: Clock,
          label: tr("Mettre le routeur à l’heure"),
          hint: tr("Règle le fuseau du pays et la mise à l’heure par internet (NTP)."),
          onClick: () => run("heure", () => repairRouterClock(routerId), tr("Heure vérifiée.")),
        },
        {
          key: "pays",
          icon: Globe,
          label: tr("Pays du Wi-Fi"),
          hint: tr("Règle les canaux Wi-Fi autorisés selon le pays."),
          cta: tr("Choisir"),
          onClick: () => setDialog("pays"),
        },
        {
          key: "update",
          icon: RefreshCw,
          label: tr("Mettre à jour"),
          hint: tr("RouterOS, firmware et paquets, redémarrages vérifiés."),
          cta: tr("Ouvrir"),
          onClick: () => setDialog("update"),
        },
      ],
    },
    {
      title: tr("Tickets"),
      icon: CalendarClock,
      actions: [
        {
          key: "dates",
          icon: CalendarClock,
          label: tr("Réparer les dates d’expiration"),
          hint: tr("Pour les tickets qui n’expirent jamais. Rien n’est supprimé."),
          onClick: () => run("dates", () => repairRouterTicketDates(routerId), tr("Dates vérifiées.")),
        },
        {
          key: "compta",
          icon: ReceiptText,
          label: tr("Réparer l’expiration et les ventes"),
          hint: tr("Affiche d’abord la simulation. Rien n’est modifié sans votre accord."),
          cta: tr("Voir"),
          onClick: () => setDialog("compta"),
        },
        {
          key: "ventes",
          icon: ChartNoAxesColumn,
          label: tr("Réparer l’affichage des ventes"),
          hint: tr("Quand le rapport reste vide. Aucune vente n’est ajoutée ni supprimée."),
          onClick: () => run("ventes", () => followJob(() => startSalesReportRepair(routerId)), tr("Affichage des ventes vérifié.")),
        },
        {
          key: "expires",
          icon: CalendarX,
          label: tr("Nettoyer les tickets expirés"),
          hint: tr("Affiche d’abord la liste. Rien n’est supprimé sans votre appui."),
          cta: tr("Voir"),
          onClick: () => setDialog("expires"),
        },
      ],
    },
    {
      title: tr("Portail captif"),
      icon: LayoutTemplate,
      actions: [
        {
          key: "repose",
          icon: LayoutTemplate,
          label: tr("Réappliquer le portail"),
          hint: tr("Remet le portail avec les tarifs de la page Forfaits."),
          onClick: () =>
            run(
              "repose",
              async () => {
                const r = await reposerPortailRouteur(routerId);
                if ("error" in r && r.error) return { error: r.error };
                const nom = "portail" in r ? r.portail : "captif";
                return { summary: tr("Portail « {0} » reposé, aux prix de la page Forfaits.", [nom]) };
              },
              tr("Portail reposé."),
            ),
        },
      ],
    },
    {
      title: "MikHmon",
      icon: KeyRound,
      actions: [
        {
          key: "creds",
          icon: KeyRound,
          label: tr("Identifiants"),
          hint: tr("Mot de passe d’administration MikHmon."),
          cta: tr("Voir"),
          onClick: openMikhmon,
        },
        {
          key: "mikhmon-local",
          icon: Globe,
          label: tr("Accès local"),
          hint: tr("MikHmon depuis le Wi-Fi du routeur (port 8087)."),
          onClick: () => run("mikhmon-local", () => fixRouterMikhmonLocalAccess(routerId), tr("Accès local MikHmon ouvert.")),
        },
        {
          key: "mikhmon",
          icon: RefreshCw,
          label: tr("Restaurer la session"),
          hint: tr("Régénère la configuration MikHmon."),
          onClick: () => run("mikhmon", () => reconfigureMikhmonSession(routerId), tr("Session MikHmon restaurée.")),
        },
      ],
    },
  ];

  const sensitive: Action[] = [
    {
      key: "reinstall",
      icon: PackageOpen,
      label: tr("Réinstaller MikHmon"),
      hint: tr("Supprime et recrée le conteneur, 1 à 3 min. Les ventes restent sur le routeur."),
      cta: tr("Continuer"),
      onClick: () => {
        setDialogError(null);
        setEffacerCle(false);
        setDialog("reinstall");
      },
    },
    {
      key: "downgrade",
      icon: Undo2,
      label: tr("Rétrograder RouterOS"),
      hint: tr("Installe une version plus ancienne ; Wi-Fi coupé quelques minutes."),
      cta: tr("Continuer"),
      onClick: () => setDialog("downgrade"),
    },
    {
      key: "reset",
      icon: RotateCcw,
      label: tr("Réinitialiser RouterOS"),
      hint: tr("Efface la configuration ; le routeur redémarre et sort du parc."),
      cta: tr("Continuer"),
      onClick: () => setDialog("reset"),
    },
    {
      key: "delete",
      icon: Trash2,
      label: tr("Retirer du parc"),
      hint: tr("Le retire de votre parc ; l’appareil lui-même n’est pas touché."),
      cta: tr("Retirer"),
      onClick: () => {
        setDialogError(null);
        setDialog("delete");
      },
    },
  ];
  const sensitiveShown = online ? sensitive : sensitive.filter((a) => a.key === "delete");

  return (
    <section aria-label={tr("Entretien")} className="space-y-4">
      {online && (
      <>
      <header>
        <h3 className="text-sm font-semibold tracking-tight text-ink">
          {tr("Entretien")}
        </h3>
        <p className="mt-1 text-sm text-ink-soft">{tr("Gestes courants. Le redémarrage et la mise à jour coupent le Wi-Fi quelques minutes.")}</p>
      </header>

      {/* Une plaque, un domaine par bande : le libellé à gauche sur grand
          écran, au-dessus sur téléphone. Pas de cartes de hauteurs inégales. */}
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper">
        {groups.map((group) => (
          <div key={group.title} className="md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
            <h4 className="flex items-center gap-2 px-5 pb-1 pt-4 text-[13px] font-semibold text-ink md:items-start md:py-4">
              <group.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-deep md:mt-0.5" />
              {tr(group.title)}
            </h4>
            <ul className="divide-y divide-line-soft md:border-l md:border-line-soft">
              {group.actions.map((action) => (
                <ActionRow key={action.key} action={action} running={running === action.key} busy={pending} result={results[action.key]} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      </>
      )}

      <details className="group rounded-2xl border border-err/20 bg-paper open:border-err/35">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 transition-colors hover:bg-err-soft/60 [&::-webkit-details-marker]:hidden">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-err-soft text-err">
            <AlertTriangle aria-hidden="true" className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">{tr("Zone sensible")}</span>
            <span className="block truncate text-xs text-ink-soft">
              {online ? tr("Réinstaller MikHmon · Rétrograder · Réinitialiser · Retirer") : tr("Retirer du parc")}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-soft transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <ul className="divide-y divide-line-soft border-t border-err/15">
          {sensitiveShown.map((action) => (
            <ActionRow key={action.key} action={action} danger running={false} busy={pending} result={results[action.key]} />
          ))}
        </ul>
      </details>

      {(dialog === "reinstall" || dialog === "delete" || dialog === "reboot") && (
        <RouterDangerDialog
          action={dialog}
          routerName={routerName}
          pending={pending}
          error={dialogError}
          confirmLabel={dialog === "reinstall" && effacerCle ? tr("Effacer la clé et réinstaller") : undefined}
          onAdmin={compteAdmin ? confirmDanger : undefined}
          onConfirm={() => confirmDanger()}
          onClose={() => {
            setCompteAdmin(false);
            setDialog(null);
            setDialogError(null);
          }}
        />
      )}
      {dialog === "mikhmon" && (
        <MikhmonCredentialsDialog
          routerName={routerName}
          password={mikhmon.password}
          loading={mikhmon.loading}
          resetting={mikhmon.resetting}
          error={mikhmon.error}
          success={mikhmon.success}
          revealed={mikhmon.revealed}
          onReveal={() => setMikhmon((m) => ({ ...m, revealed: !m.revealed }))}
          onReset={resetMikhmon}
          onClose={() => {
            if (!mikhmon.resetting) setDialog(null);
          }}
        />
      )}
      {dialog === "expires" && (
        <ExpiredTicketsDialog
          routerId={routerId}
          routerName={routerName}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            const at = new Date().toLocaleTimeString(tr.locale, { hour: "2-digit", minute: "2-digit" });
            setResults((prev) => ({ ...prev, expires: { ok: true, text, at } }));
            router.refresh();
          }}
        />
      )}
      {dialog === "pays" && (
        <WifiCountryDialog
          routerId={routerId}
          routerName={routerName}
          pays={pays}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            const at = new Date().toLocaleTimeString(tr.locale, { hour: "2-digit", minute: "2-digit" });
            setResults((prev) => ({ ...prev, pays: { ok: true, text, at } }));
            router.refresh();
          }}
        />
      )}
      {dialog === "compta" && <AccountingRepairDialog routerId={routerId} routerName={routerName} onClose={() => setDialog(null)} />}
      {dialog === "update" && <RouterUpdateDialog routerId={routerId} routerName={routerName} onClose={() => setDialog(null)} />}
      {dialog === "downgrade" && <RouterOsDowngradeDialog routerId={routerId} routerName={routerName} onClose={() => setDialog(null)} />}
      {dialog === "reset" && <RouterResetDialog routerId={routerId} routerName={routerName} onClose={() => setDialog(null)} />}
    </section>
  );
}

type Action = { key: string; icon: typeof Gauge; label: string; hint: string; cta?: string; onClick: () => void };

function ActionRow({
  action,
  danger,
  running,
  busy,
  result,
}: {
  action: Action;
  danger?: boolean;
  running: boolean;
  busy: boolean;
  result?: Result;
}) {
  const tr = useTr();
  const cta = action.cta ?? (result?.ok ? tr("Relancer") : tr("Lancer"));
  return (
    <li className="flex items-center gap-4 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{tr(action.label)}</p>
        {running ? (
          <p role="status" className="mt-0.5 flex items-center gap-1.5 text-xs text-ink">
            <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />{tr(" En cours…")}
          </p>
        ) : result ? (
          <p title={tr(result.text)} className={`mt-0.5 line-clamp-4 text-xs ${result.ok ? "text-ok" : "text-err"}`}>
            {result.at} · {tr(result.text)}
          </p>
        ) : (
          <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-soft">{tr(action.hint)}</p>
        )}
      </div>
      <button
        type="button"
        onClick={action.onClick}
        disabled={busy}
        aria-label={`${cta} : ${action.label}`}
        className={`inline-flex h-9 min-w-[4.75rem] shrink-0 items-center justify-center rounded-full border px-3.5 text-[13px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
          danger
            ? "border-err/30 text-err hover:border-err hover:bg-err hover:text-white"
            : "border-line text-ink hover:border-ink hover:bg-ink hover:text-paper"
        }`}
      >
        {running ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : cta}
      </button>
    </li>
  );
}
