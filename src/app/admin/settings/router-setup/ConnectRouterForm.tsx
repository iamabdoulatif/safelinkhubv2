"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { connectRouter } from "@/lib/mikrotik/actions";
import FeatureAccessRequestModal from "@/components/billing/FeatureAccessRequestModal";
import type { FeatureAccessId } from "@/lib/billing/feature-access-config";
import LabelScanButton from "./LabelScanButton";
import type { MikrotikLabel } from "@/lib/mikrotik/label-parse";
import RouterLocationPicker from "@/components/mikrotik/RouterLocationPicker";
import { champDom, envoyerPage, useFormulaireNoura } from "@/components/support/noura-ecran";
import { useTr } from "@/lib/i18n/phrases/client";

type ConnectState =
  | { success?: boolean; error?: string; needsAuthorization?: FeatureAccessId }
  | undefined;

export default function ConnectRouterForm() {
  const tr = useTr();
  const [state0, formAction, pending] = useActionState(connectRouter, undefined);
  const state = state0 as ConnectState;
  const [gateDismissed, setGateDismissed] = useState(false);
  const locked = state?.needsAuthorization ?? null;

  // Champs pré-remplissables par le scan d'étiquette (contrôlés pour ça).
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [scanned, setScanned] = useState(false);

  function applyScan(label: MikrotikLabel) {
    if (label.model) setName(label.model);
    setUsername(label.username ?? "admin");
    if (label.password) setPassword(label.password);
    setScanned(true);
  }

  useFormulaireNoura({
    etape: `Étape 1 sur 4 : connexion directe${state?.success ? " (terminée)" : pending ? " (envoi)" : ""}`,
    bienvenue: state?.success
      ? "Votre routeur est connecté."
      : pending
        ? ""
        : locked
          ? "Cette fonction demande l'autorisation de l'administrateur. La demande se fait à l'écran."
          : state?.error
            ? `Refusé : ${state.error}`
            : "En connexion directe, il me faut le nom du routeur et son adresse IP. Quel nom voulez-vous lui donner ?",
    action: pending || state?.success ? undefined : { libelle: "Connecter le routeur", verbe: "connecte", faire: () => envoyerPage('input[name="host"]') },
    champs: [
      champDom("name", "nom_routeur", "Nom du routeur", "obligatoire"),
      champDom("host", "adresse_ip", "Hôte / adresse IP", "obligatoire ; adresse joignable depuis internet"),
      champDom("apiPort", "port_api", "Port API", "8728 d'ordinaire"),
      champDom("username", "identifiant", "Nom d'utilisateur", "admin d'ordinaire ; le mot de passe se tape à l'écran"),
      champDom("locationNeighbourhood", "quartier", "Quartier", "facultatif, ex. derrière rails, Angré 8e tranche"),
      champDom("locationCommune", "commune", "Commune ou ville", "facultatif, ex. Abobo, Cocody, Bouaké"),
      champDom("locationStreet", "rue", "Rue", "facultatif"),
    ],
  });

  if (state?.success) {
    return (
      <div className="rounded-lg bg-clay px-4 py-3 text-sm text-ok">
        {tr("Routeur connecté avec succès. Consultez les statistiques en direct sur le")}{" "}
        <Link href="/admin/router" className="font-semibold underline">
          {tr("tableau de bord du routeur")}
        </Link>
        .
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
              {tr("Lier un MikroTik nécessite l'autorisation de l'administrateur.")}{" "}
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

      <LabelScanButton onResult={applyScan} />
      <p className="text-xs text-ink-soft">
        {tr("Astuce : scannez le guide/étiquette du MikroTik pour remplir automatiquement le nom, l'utilisateur et le mot de passe par défaut.")}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-ink">
            {tr("Nom du routeur")}
          </label>
          <input
            name="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="hAP ac lite"
            className="w-full rounded-lg border border-line-soft px-3 py-2 text-sm placeholder:text-ink-soft focus:border-ink"
          />
        </div>

        <div className="col-span-2">
          <RouterLocationPicker />
        </div>

        <div className="col-span-2 sm:col-span-1">
          <label className="mb-1 block text-sm font-medium text-ink">
            {tr("Hôte / Adresse IP")}
          </label>
          <input
            name="host"
            required
            placeholder="192.168.88.1"
            className="field w-full placeholder:text-ink-soft"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-ink">
            {tr("Port API")}
          </label>
          <input
            name="apiPort"
            type="number"
            defaultValue={8728}
            className="field w-full"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-ink">
            {tr("Nom d'utilisateur")}
          </label>
          <input
            name="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin"
            className="w-full rounded-lg border border-line-soft px-3 py-2 text-sm placeholder:text-ink-soft focus:border-ink"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-sm font-medium text-ink">{tr("Mot de passe")}</label>
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="text-xs font-medium text-ink-soft underline"
            >
              {showPassword ? tr("Masquer") : tr("Afficher")}
            </button>
          </div>
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-line-soft px-3 py-2 text-sm focus:border-ink"
          />
        </div>
      </div>

      {scanned && (
        <p className="rounded-lg bg-clay px-3 py-2 text-sm text-ink-soft">
          {tr("Champs pré-remplis par le scan — ")}<b className="text-ink">{tr("vérifiez le mot de passe")}</b>{" "}
          {tr("(l'OCR peut confondre O/0, I/1) avant de connecter.")}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="btn btn-md btn-secondary"
      >
        {pending ? tr("Connexion...") : tr("Connecter le routeur")}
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
