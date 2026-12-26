"use client";

import { useState } from "react";
import GenerateScriptForm from "../settings/router-setup/GenerateScriptForm";
import GenerateOpenvpnScriptForm from "./GenerateOpenvpnScriptForm";

const DEVICE_MODE_UNLOCK_SCRIPT = `/system/device-mode/update mode=advanced container=yes hotspot=yes scheduler=yes fetch=yes activation-timeout=10m
# Confirmez ensuite physiquement dans les 10 minutes : bouton reset/mode ou coupure d'alimentation froide.
/system/device-mode/print`;

export type Method = "wireguard" | "openvpn" | "sstp";

/* Un tunnel par famille de routeur et de réseau. Le libellé dit pour QUI il
   est fait : WireGuard n'existe pas avant RouterOS 7, OpenVPN passe partout
   sauf là où le FAI bloque le 1194, SSTP passe par le 443 comme le web. */
const METHODS: Record<Method, { label: string; hint: string; description: string }> = {
  wireguard: {
    label: "WireGuard",
    hint: "RouterOS 7",
    description:
      "Installe automatiquement un tunnel WireGuard sur le routeur. Aucune IP publique ni redirection de port requise.",
  },
  openvpn: {
    label: "OpenVPN",
    hint: "RouterOS 6 et 7",
    description:
      "Pour les routeurs en RouterOS 6 (jusqu'à 6.49) ou 7 : client OpenVPN authentifié par identifiant et mot de passe, sur le port TCP 1194. Aucune IP publique requise.",
  },
  sstp: {
    label: "SSTP",
    hint: "RouterOS 6 et 7 · port 443",
    description:
      "Quand le réseau du routeur ne laisse sortir que le web : le tunnel voyage en HTTPS sur le port 443. Idéal pour RouterOS 6 derrière une box ou un opérateur qui bloque OpenVPN.",
  },
};

export default function RemoteAccessTabs({ initialMethod = "wireguard" }: { initialMethod?: Method }) {
  const [method, setMethod] = useState<Method>(initialMethod);
  const m = METHODS[method];

  return (
    <div>
      <div role="group" aria-label="Type de tunnel" className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(METHODS) as Method[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={method === key}
            onClick={() => setMethod(key)}
            className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-2.5 text-left hover:border-line-strong aria-pressed:border-ink aria-pressed:bg-clay sm:flex-col sm:items-start sm:justify-start sm:gap-0.5"
          >
            <span className="text-sm font-semibold text-ink">{METHODS[key].label}</span>
            <span className="text-xs text-ink-soft">{METHODS[key].hint}</span>
          </button>
        ))}
      </div>

      <h3 className="mt-6 text-base font-semibold text-ink">Nouveau tunnel {m.label}</h3>
      <p className="mt-1 text-sm leading-6 text-ink-soft">{m.description}</p>

      <div className="mt-5">
        {method === "wireguard" ? (
          <GenerateScriptForm />
        ) : (
          <GenerateOpenvpnScriptForm key={method} tunnel={method} />
        )}
      </div>

      {/* device-mode n'existe qu'à partir de RouterOS 7 : la note n'a de sens
          que pour WireGuard. */}
      {method === "wireguard" && (
        <div className="mt-6 rounded-xl border border-line bg-clay px-4 py-3 text-xs leading-5 text-ink-soft">
          <p>
            <strong className="font-semibold text-ink">« not allowed by device mode » ?</strong>{" "}
            Exécutez cette commande sur le routeur, puis confirmez physiquement dans les 10 minutes
            pour débloquer l&apos;exécution de scripts :
          </p>
          <pre className="mt-2 code-block px-3 py-2">{DEVICE_MODE_UNLOCK_SCRIPT}</pre>
        </div>
      )}
    </div>
  );
}
