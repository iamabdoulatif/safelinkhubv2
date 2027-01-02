"use client";

import { useState } from "react";
import Hologram, { type HologramModel } from "./Hologram";

const MODELS: HologramModel[] = ["nvr", "dvr", "camera"];

type Kind = { name: string; text: string; fit: string };

/**
 * Les trois montages de vidéosurveillance. Un seul hologramme à l'écran : celui
 * du montage choisi, derrière la liste sur téléphone, à côté sur ordinateur.
 */
export default function CameraKinds({ kinds, choose, note }: { kinds: readonly Kind[]; choose: string; note: string }) {
  const [chosen, setChosen] = useState(0);
  return (
    <div className="mt-6 grid gap-6 lg:mt-0 lg:grid-cols-[1.25fr_1fr] lg:items-center lg:gap-12">
      <div className="relative -mx-4 h-[20rem] sm:mx-0 sm:h-[28rem] lg:h-[36rem]">
        <Hologram key={MODELS[chosen]} model={MODELS[chosen]} tone="nuit" interactive className="absolute inset-0 h-full w-full" />
      </div>
      <div>
        <div role="group" aria-label={choose} className="divide-y divide-white/15 border-y border-white/15">
          {kinds.map((kind, i) => {
            const on = chosen === i;
            return (
              <button
                key={kind.name}
                type="button"
                aria-pressed={on}
                onClick={() => setChosen(i)}
                className="block w-full py-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
              >
                <span className={`lp-h3 block transition-colors ${on ? "text-brand" : "text-white hover:text-brand"}`}>{kind.name}</span>
                {/* Le texte reste lisible même non choisi : rien à deviner derrière un clic. */}
                <span className={`lp-text mt-1.5 block transition-colors ${on ? "text-white/90" : "text-white/65"}`}>{kind.text}</span>
                <span className={`mt-1.5 block text-[13px] leading-5 transition-colors ${on ? "text-white/75" : "text-white/60"}`}>{kind.fit}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-5 text-[13px] leading-5 text-white/65">{note}</p>
      </div>
    </div>
  );
}
