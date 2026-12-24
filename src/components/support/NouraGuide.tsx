"use client";

import { Mic } from "lucide-react";
import { ouvrirNoura, useNouraPresente } from "./noura-ecran";
import { NOURA } from "./support-chat-ui";

/** Dans un parcours : remplir les cases en parlant, au lieu de les taper. */
export default function NouraGuide({ remplir = true }: { remplir?: boolean }) {
  if (!useNouraPresente()) return null;
  return (
    <button
      type="button"
      onClick={ouvrirNoura}
      className="mt-4 flex w-full items-center gap-3 rounded-xl border border-line bg-paper px-4 py-3 text-left hover:bg-clay"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
      <img src={NOURA} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{remplir ? "Remplir en parlant avec Noura" : "Parler à Noura pendant l'installation"}</span>
        <span className="block text-[13px] leading-5 text-ink-soft">
          {remplir ? "Elle pose les questions et remplit les cases. Vous pouvez toujours écrire ou cliquer." : "Elle suit l'avancement, et cherche la cause si l'installation s'arrête."}
        </span>
      </span>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-ink">
        <Mic aria-hidden="true" className="h-5 w-5" />
      </span>
    </button>
  );
}
