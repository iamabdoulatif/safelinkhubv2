"use client";

import { useState } from "react";
import Link from "next/link";
import { Plug, ShieldCheck } from "lucide-react";
import GenerateScriptForm from "./GenerateScriptForm";
import ConnectRouterForm from "./ConnectRouterForm";
import TargetProfileCard from "./TargetProfileCard";
import CopyCommand from "./CopyCommand";
import { useTr } from "@/lib/i18n/phrases/client";

/**
 * Active l'API et la réserve au serveur SafeLinkHub, en une ligne.
 *
 * `address=` sur le SERVICE plutôt que deux règles de pare-feu : l'ancien
 * script laissait `<your-safelinkhub-server-ip>` à remplacer à la main, et son
 * `place-before=0` échoue sur un routeur dont la liste de filtres est vide.
 * La syntaxe à espaces passe en RouterOS 6 comme en 7 (la 7.24 affiche un
 * simple avertissement de dépréciation de `address`).
 */
export function enableApiScript(serverIp: string | null) {
  return `/ip service set api port=8728 address=${serverIp ?? "<ip-du-serveur-safelinkhub>"}/32 disabled=no`;
}

export default function MethodTabs({ serverIp = null }: { serverIp?: string | null }) {
  const tr = useTr();
  const apiScript = enableApiScript(serverIp);
  const [method, setMethod] = useState<"vpn" | "direct">("vpn");

  return (
    <div>
      <div className="flex justify-center">
        <div role="group" aria-label={tr("Méthode de connexion")} className="flex w-full flex-col gap-1 rounded-2xl bg-clay p-1 sm:w-auto sm:flex-row sm:rounded-full">
          {(
            [
              ["vpn", "Automatique (tunnel VPN)"],
              ["direct", tr("Avancé : connexion directe")],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={method === key}
              onClick={() => setMethod(key)}
              className={`flex min-h-11 items-center justify-center rounded-full border px-4 text-center text-[13px] transition-colors sm:h-9 sm:min-h-0 sm:whitespace-nowrap ${
                method === key
                  ? "border-line bg-paper font-semibold text-ink"
                  : "border-transparent font-medium text-ink-soft hover:text-ink"
              }`}
            >
              {tr(label)}
            </button>
          ))}
        </div>
      </div>

      {method === "vpn" ? (
        <div className="mt-8 space-y-6">
          <p className="rounded-xl border border-brand-deep/25 bg-brand/15 px-5 py-4 text-sm text-ink-soft">
            <strong className="font-semibold text-ink">{tr("MikroTik neuf ?")}</strong>{tr(" Rien à préparer : la commande de l'étape 1 ouvre son device-mode, vous demande une seule coupure de courant, puis termine seule l'installation. Gardez sa configuration d'usine, câble internet sur le port 1.")}
          </p>

          <div className="rounded-xl border border-line bg-paper p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-deep text-sm font-semibold text-white">
                1
              </span>
              <h2 className="font-semibold text-ink">{tr("Accès distant sécurisé")}</h2>
            </div>
            <p className="mt-2 text-sm text-ink-soft">
              {tr("Installez le tunnel de gestion SafeLinkHub sur votre routeur. Aucune IP publique ni redirection de port requise — le routeur se connecte vers SafeLinkHub via un tunnel WireGuard.")}
            </p>

            <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-[13px] text-ink-soft">
              <strong className="font-semibold text-ink">{tr("Routeur en RouterOS 6 (jusqu'à 6.49) ?")}</strong>{" "}
              {tr("WireGuard n'existe qu'à partir de RouterOS 7. Reliez-le en")}{" "}
              <Link href="/admin/remote-access?tunnel=openvpn" className="font-semibold text-brand-deep underline">
                {tr("OpenVPN")}
              </Link>
              {tr(", ou en")}{" "}
              <Link href="/admin/remote-access?tunnel=sstp" className="font-semibold text-brand-deep underline">
                {tr("SSTP")}
              </Link>{" "}
              {tr("si son réseau ne laisse passer que le web (port 443).")}
            </p>

            <div className="mt-4">
              <GenerateScriptForm />
            </div>

          </div>
        </div>
      ) : (
        <>
          <div className="mt-8 border border-line bg-paper p-6 rounded-xl">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-ok" />
              <h2 className="font-semibold text-ink">
                {tr("Étape 1 : Activer l'accès API RouterOS")}
              </h2>
            </div>
            <p className="mt-1 text-sm text-ink-soft">
              {tr("Exécutez ceci dans le terminal MikroTik : l'API est activée et n'accepte que le serveur SafeLinkHub")}{serverIp ? ` (${serverIp})` : ""}{tr(". Compatible RouterOS 6 et 7.")}
            </p>

            <div className="mt-4">
              <h3 className="text-sm font-medium text-ink">
                {tr("Script d'activation de l'API")}
              </h3>
              <CopyCommand command={apiScript} />
              <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-xs text-warn">
                {tr("Ne fonctionne que si le routeur a une IP publique joignable depuis internet (pas derrière une box ou un opérateur 4G qui partage l'adresse). L'API 8728 n'est pas chiffrée : sans IP publique, ou pour chiffrer, préférez le tunnel VPN.")}
              </p>
            </div>
          </div>

          <div className="mt-6 border border-line bg-paper p-6 rounded-xl">
            <div className="flex items-center gap-2">
              <Plug className="h-5 w-5 text-ok" />
              <h2 className="font-semibold text-ink">
                {tr("Étape 2 : Connecter votre routeur")}
              </h2>
            </div>
            <p className="mt-1 text-sm text-ink-soft">
              {tr("Entrez les identifiants de votre routeur pour vous connecter via l'API RouterOS.")}
            </p>

            <div className="mt-4">
              <ConnectRouterForm />
            </div>
          </div>
        </>
      )}
      {/* Référence technique (ce que l'auto-setup va poser) : consultée, pas
          suivie — elle vient APRÈS les étapes, pas devant l'étape 0. */}
      <div className="mt-8">
        <TargetProfileCard />
      </div>
    </div>
  );
}
