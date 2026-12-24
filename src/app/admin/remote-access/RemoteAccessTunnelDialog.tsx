"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import RemoteAccessTabs, { type Method } from "./RemoteAccessTabs";

/** `openFromUrl` : s'ouvre seul quand l'adresse porte ?tunnel=… (renvoi depuis
 *  la configuration routeur). Une seule instance de la page doit l'avoir. */
export default function RemoteAccessTunnelDialog({ openFromUrl = false }: { openFromUrl?: boolean }) {
  const [open, setOpen] = useState(false);
  const [initialMethod, setInitialMethod] = useState<Method>("wireguard");

  useEffect(() => {
    if (!openFromUrl) return;
    const asked = new URLSearchParams(window.location.search).get("tunnel");
    if (asked === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'adresse n'est connue qu'au navigateur
    setInitialMethod(asked === "openvpn" || asked === "sstp" ? asked : "wireguard");
    setOpen(true);
  }, [openFromUrl]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-md btn-primary shrink-0">
        <Plus className="h-4 w-4" aria-hidden="true" />
        Installer un tunnel
      </button>
      {open && (
        <Sheet
          wide
          label="Installer un tunnel"
          onClose={() => setOpen(false)}
          header={
            <h2 id="tunnel-dialog-title" className="text-lg font-semibold tracking-tight text-ink">
              Installer un tunnel
            </h2>
          }
        >
          <RemoteAccessTabs initialMethod={initialMethod} />
        </Sheet>
      )}
    </>
  );
}
