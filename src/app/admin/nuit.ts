import type { CSSProperties } from "react";

/* La bande sombre réemploie les composants clairs de l'admin (sélecteur de
   dates, champs) : on retourne leurs jetons au lieu de les redessiner. */
export const NUIT = {
  "--ink": "#ffffff",
  "--ink-soft": "#c3d2c8",
  "--paper": "#24462f",
  "--clay": "#2c5438",
  "--line": "#3b5e47",
  "--line-soft": "#0d2415",
  "--line-strong": "#7d9c86",
  colorScheme: "dark",
} as CSSProperties;
