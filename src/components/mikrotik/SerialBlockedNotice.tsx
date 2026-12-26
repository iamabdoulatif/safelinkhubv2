"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getSerialUnlockStatus } from "@/lib/mikrotik/serial-unlock-actions";
import SerialUnlockRequestModal from "./SerialUnlockRequestModal";
import { useTr } from "@/lib/i18n/phrases/client";

/**
 * Le tunnel est monté et le routeur répond, mais son numéro de série appartient
 * à un autre compte : sans ce message, l'écran disait « hors ligne » et envoyait
 * chercher une panne de script ou de WireGuard qui n'existe pas.
 */
export default function SerialBlockedNotice({ routerId, serial, superadmin }: { routerId: string; serial: string; superadmin: boolean }) {
  const tr = useTr();
  const [demande, setDemande] = useState<{ latestStatus: string | null } | null>(null);

  return (
    <div role="alert" className="flex gap-3 rounded-xl border border-warn/30 bg-warn-soft p-4 text-sm text-ink">
      <ShieldAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
      <div className="min-w-0">
        <p className="font-semibold">{tr("Le script a bien marché, mais ce MikroTik appartient à un autre compte.")}</p>
        <p className="mt-1 leading-6 text-ink-soft">
          {tr("Son tunnel est actif et il répond. SafeLinkHub le garde hors ligne parce que son numéro de série")}{" "}
          <span className="font-mono text-ink">{serial}</span>{tr(" est déjà rattaché ailleurs. Réinstaller n'y changera rien.")}
        </p>
        {superadmin ? (
          <Link href={`/admin/router/${routerId}`} className="btn btn-md btn-secondary mt-3">
            {tr("Transférer ce MikroTik ici")}
          </Link>
        ) : (
          <button
            type="button"
            className="btn btn-md btn-secondary mt-3"
            onClick={async () => setDemande(await getSerialUnlockStatus(serial).catch(() => ({ latestStatus: null })))}
          >
            {tr("Demander le déblocage")}
          </button>
        )}
      </div>
      <SerialUnlockRequestModal
        open={demande !== null}
        onClose={() => setDemande(null)}
        serial={serial}
        routerId={routerId}
        latestStatus={demande?.latestStatus}
      />
    </div>
  );
}
