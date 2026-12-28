"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Lock } from "lucide-react";
import { ButtonLoader } from "@/components/FancyLoader";
import { generateInstallScript, checkRouterConnection } from "@/lib/mikrotik/actions";
import FeatureAccessRequestModal from "@/components/billing/FeatureAccessRequestModal";
import RouterLocationPicker from "@/components/mikrotik/RouterLocationPicker";
import type { FeatureAccessId } from "@/lib/billing/feature-access-config";
import { phoneInstallScript, removableMediaNotice, terminalInstallCommand } from "@/lib/mikrotik/provisioning-commands";
import SerialBlockedNotice from "@/components/mikrotik/SerialBlockedNotice";
import CopyCommand from "./CopyCommand";
import FactoryPasswordField from "./FactoryPasswordField";
import { champDom, envoyerPage, useFormulaireNoura } from "@/components/support/noura-ecran";
import { useTr } from "@/lib/i18n/phrases/client";

type ConnectionState = "idle" | "waiting" | "connected" | "timeout";

type GenState =
  | {
      success?: boolean;
      routerId?: string;
      command?: string;
      name?: string;
      error?: string;
      needsAuthorization?: FeatureAccessId;
    }
  | undefined;

export default function GenerateScriptForm() {
  const tr = useTr();
  const router = useRouter();
  const [state0, formAction, pending] = useActionState(generateInstallScript, undefined);
  const state = state0 as GenState;
  const [copied, setCopied] = useState(false);
  const [blocked, setBlocked] = useState<{ serial: string; superadmin: boolean } | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [gateDismissed, setGateDismissed] = useState(false);
  const pollCount = useRef(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const [scannedModel, setScannedModel] = useState<string | null>(null);
  const locked = state?.needsAuthorization ?? null;
  // Même script que le téléphone : un MikroTik neuf ouvre son device-mode puis
  // finit seul après la coupure de courant (plus d'agent local).
  const command = state?.command ? terminalInstallCommand(state.command) : undefined;

  useEffect(() => {
    if (!state?.success || !state.routerId) return;

    // Starting a polling loop (with its own interval + cleanup below) needs
    // to flip the UI into "waiting" the moment the action succeeds; there's
    // no render-time equivalent for "kick off an interval and reflect that".
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConnection("waiting");
    pollCount.current = 0;
    let cancelled = false;

    const interval = setInterval(async () => {
      pollCount.current += 1;
      const result = await checkRouterConnection(state.routerId!);
      if (cancelled) return;
      setBlocked((result && "blocked" in result && result.blocked) || null);

      if (result?.connected) {
        setConnection("connected");
        clearInterval(interval);
      } else if (pollCount.current >= 120) {
        // ~10 minutes à 5 s : coupure de courant, redémarrage puis installation
        setConnection("timeout");
        clearInterval(interval);
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [state]);

  useFormulaireNoura(
    connection === "connected"
      ? {
          etape: "Étape 1 sur 4 : routeur relié",
          bienvenue: "Votre routeur est relié à SafeLinkHub. Dites « oui, continue » pour passer au réseau du hotspot.",
          champs: [],
          action: {
            libelle: "Passer à la topologie réseau",
            verbe: "continue",
            faire: () => router.push(`/admin/settings/router-setup?router=${state?.routerId}`),
          },
        }
      : command
        ? {
            etape: "Étape 1 sur 4 : commande à coller",
            bienvenue:
              "La commande est prête. Copiez-la, collez-la dans New Terminal, sur WinBox, puis validez. Si le MikroTik est neuf, débranchez son courant dix secondes quand il le demande. Je surveille sa connexion.",
            etat: blocked
              ? "Le MikroTik répond, mais son numéro de série appartient à un autre compte : il faut le transférer."
              : connection === "timeout"
                ? "Toujours pas de connexion après 10 minutes."
                : "En attente de la connexion du routeur.",
            champs: [],
          }
        : {
            etape: `Étape 1 sur 4 : relier le MikroTik${pending ? " (envoi)" : ""}`,
            bienvenue: pending
              ? ""
              : locked
                ? "Cette fonction demande l'autorisation de l'administrateur. La demande se fait à l'écran."
                : state?.error
                  ? `Refusé : ${state.error}`
                  : "On relie votre MikroTik ensemble. Quel nom voulez-vous lui donner ?",
            action: pending ? undefined : { libelle: "Générer le script d'installation", verbe: "genere", faire: () => envoyerPage('input[name="name"]') },
            champs: [
              champDom("name", "nom_routeur", "Nom du routeur", "obligatoire ; souvent le nom de la zone. Ensuite, bouton « Générer le script d'installation »"),
              champDom("locationNeighbourhood", "quartier", "Quartier", "facultatif, ex. derrière rails, Angré 8e tranche"),
              champDom("locationCommune", "commune", "Commune ou ville", "facultatif, ex. Abobo, Cocody, Bouaké"),
              champDom("locationStreet", "rue", "Rue", "facultatif"),
            ],
          },
  );

  function copyCommand() {
    if (!command) return;
    navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (connection === "connected") {
    return (
      <div className="rounded-lg bg-clay px-4 py-3 text-sm text-ok">
        {tr("Routeur connecté avec succès via le tunnel VPN. Consultez les statistiques en direct sur le")}{" "}
        <Link href="/admin/router" className="font-semibold underline">
          {tr("tableau de bord du routeur")}
        </Link>
        {tr(". SafeLinkHub met maintenant RouterOS et le firmware à jour : le routeur redémarre une ou deux fois dans les minutes qui viennent.")}
      </div>
    );
  }

  if (state?.success && command) {
    return (
      <div>
        <h3 className="text-sm font-medium text-ink">
          {tr("Script d'installation de l'accès distant")}
        </h3>
        <p className="text-sm text-ink-soft">
          {tr("Copiez cette commande, collez-la dans ")}<strong className="font-semibold text-ink">{tr("New Terminal")}</strong>{" "}
          {tr("(WinBox) et validez.")}
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          <strong className="font-semibold text-ink">{tr("MikroTik neuf ?")}</strong>{tr(" Le terminal s'arrête sur la demande de device-mode : débranchez l'alimentation du routeur, puis rebranchez-la dans les 10 minutes. Il termine seul l'installation au rallumage.")}
        </p>
        <p role="note" className="mt-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
          <strong className="font-semibold">{tr("Clé USB / carte microSD :")}</strong> {tr(removableMediaNotice(scannedModel))}
        </p>
        <div className="relative mt-2">
          <pre className="code-block max-h-48 overflow-auto whitespace-pre-wrap break-all p-4 pr-12">
            {command}
          </pre>
          <button
            onClick={copyCommand}
            className="absolute right-2 top-2 rounded-lg bg-slate-deep-line p-1.5 text-white hover:bg-slate-deep-line"
            title={tr("Copier la commande")}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
        <details className="mt-3 text-sm text-ink-soft">
          <summary className="cursor-pointer py-2 font-semibold text-ink">
            {tr("Le terminal refuse la commande ? (ancien WinBox 3)")}
          </summary>
          <p>
            {tr("Passez sans le terminal : dans WinBox, ouvrez System, puis Scripts, et cliquez sur +. Collez ce texte dans le champ Source, cliquez sur Apply, puis sur Run Script.")}
          </p>
          <CopyCommand command={phoneInstallScript(state.command!)} />
        </details>

        {blocked && (
          <div className="mt-4">
            <SerialBlockedNotice routerId={state.routerId!} {...blocked} />
          </div>
        )}
        <div className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
          {!blocked && connection === "waiting" && (
            <>
              <ButtonLoader size="sm" color="currentColor" />
              {tr("En attente de connexion du routeur...")}
            </>
          )}
          {!blocked && connection === "timeout" && (
            <span className="text-warn">
              {tr("Toujours en attente après 10 minutes. Vérifiez que la commande s'est exécutée sans erreur sur le routeur, puis laissez cette page ouverte.")}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <form action={formAction} className="space-y-4">
        {locked ? (
          <div className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">{tr("Fonctionnalité verrouillée")}</p>
              <p className="mt-0.5">
                {tr("La création d'un tunnel nécessite l'autorisation de l'administrateur.")}{" "}
                <button
                  type="button"
                  onClick={() => setGateDismissed(false)}
                  className="font-semibold underline"
                >
                  {tr("Demander l'accès")}
                </button>
                .
              </p>
            </div>
          </div>
        ) : (
          state?.error && (
            <p className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">{tr(state.error)}</p>
          )
        )}
        <div>
          <label className="mb-1 block text-sm font-medium text-ink">
            {tr("Nom du routeur")}
          </label>
          <input
            ref={nameRef}
            name="name"
            required
            placeholder="hAP ac lite"
            className="field w-full placeholder:text-ink-soft"
          />
        </div>
        <FactoryPasswordField
          onLabel={(label) => {
            setScannedModel(label.model);
            if (label.model && nameRef.current && !nameRef.current.value) nameRef.current.value = label.model;
          }}
        />
        <RouterLocationPicker />
        <button
          type="submit"
          disabled={pending}
          className="btn btn-md btn-secondary"
        >
          {pending ? tr("Génération...") : tr("Générer le script d'installation")}
        </button>
      </form>
      {locked && (
        <FeatureAccessRequestModal
          open={!gateDismissed}
          onClose={() => setGateDismissed(true)}
          feature={locked}
        />
      )}
    </>
  );
}
