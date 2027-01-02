"use client";

import { useEffect, useRef, useState } from "react";
import type { HologramTone, HologramView } from "./hologram-engine";

/** Un modèle par fichier de public/landing/hologrammes-v1, avec son meilleur angle. */
const VIEWS = {
  routeur: { yaw: 0.6, pitch: 0.42, spin: 0.14, explode: 1, zoom: 1.12 },
  cellulaire: { yaw: -0.5, pitch: 0.36, spin: 0.12, explode: 1, zoom: 1.12 },
  baie: { yaw: 0.45, pitch: 0.2, spin: 0, explode: 0.9, zoom: 1.02 },
  villages: { yaw: 0.25, pitch: 0.55, spin: 0.05, explode: 0, zoom: 1.12 },
  antennes: { yaw: 0.3, pitch: 0.2, spin: 0, explode: 0, zoom: 1.15 },
  nvr: { yaw: 0.32, pitch: 0.3, spin: 0, explode: 1, zoom: 1.3 },
  dvr: { yaw: -0.3, pitch: 0.3, spin: 0, explode: 1, zoom: 1.3 },
  camera: { yaw: 0.35, pitch: 0.16, spin: 0, explode: 1, zoom: 1.25 },
} satisfies Record<string, HologramView>;

export type HologramModel = keyof typeof VIEWS;

/**
 * Hologramme 3D d'un équipement ou d'un village, tiré des modèles du film.
 *
 * Décor : invisible pour les lecteurs d'écran, et posé DERRIÈRE le contenu hors
 * du hero (`tone="jour"` à l'encre sur fond clair, `"nuit"` en lumière sur fond
 * sombre). Le moteur et le modèle ne sont chargés qu'à l'approche, et rendus dès
 * qu'on s'éloigne : Chrome Android n'accepte que 8 contextes WebGL par page et
 * coupe le plus ancien au-delà (un voile gris à la place de l'hologramme).
 * Économie de données : rien n'est chargé. Mouvement réduit : une image fixe.
 */
export default function Hologram({
  model,
  tone,
  className = "",
  interactive = false,
  view,
}: {
  model: HologramModel;
  tone: HologramTone;
  className?: string;
  /** Se tourne au doigt ou à la souris ; le défilement vertical reste libre. */
  interactive?: boolean;
  view?: Partial<HologramView>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Un canvas dont on a rendu le contexte ne peut plus servir : chaque retour à l'écran en monte un neuf.
  const [life, setLife] = useState(0);
  const custom = JSON.stringify(view ?? {});

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stop: (() => void) | undefined;
    let gone = false;
    let near = false;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (near && !entry.isIntersecting) return setLife((n) => n + 1);
        if (near || !entry.isIntersecting) return;
        near = true;
        void import("./hologram-engine").then(({ startHologram }) => {
          if (!gone) stop = startHologram(canvas, `/landing/hologrammes-v1/${model}.bin`, tone, { ...VIEWS[model], ...JSON.parse(custom) }, still, interactive);
        });
      },
      { rootMargin: "300px 0px" },
    );
    seen.observe(canvas);
    return () => {
      gone = true;
      seen.disconnect();
      stop?.();
    };
  }, [model, tone, interactive, custom, life]);

  return (
    <canvas
      key={life}
      ref={ref}
      aria-hidden="true"
      className={`${interactive ? "cursor-grab touch-pan-y active:cursor-grabbing" : "pointer-events-none"} ${className}`}
    />
  );
}

/**
 * Hologramme de fond d'une section : il reste derrière les blocs, à hauteur
 * d'écran, pendant tout le défilement. La section porte `relative` et, sur fond
 * clair, `sur-holo` : ses blocs sont transparents et le laissent voir.
 */
export function HologramBackdrop({ model, tone, view, className = "" }: { model: HologramModel; tone: HologramTone; view?: Partial<HologramView>; className?: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="sticky top-0 h-full max-h-svh">
        <Hologram model={model} tone={tone} view={view} className={`absolute inset-0 h-full w-full ${className}`} />
      </div>
    </div>
  );
}
