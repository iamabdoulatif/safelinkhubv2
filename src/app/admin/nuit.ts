import type { CSSProperties } from "react";

/* La bande sombre réemploie les composants clairs de l'admin (sélecteur de
   dates, champs) : on retourne leurs jetons au lieu de les redessiner. */
export const NUIT = {
  "--ink": "#ffffff",
  "--ink-soft": "#A9B2AB",
  "--paper": "#1A201C",
  "--clay": "#2B332D",
  "--line": "#3A443D",
  "--line-soft": "#050705",
  "--line-strong": "#7F8C83",
  colorScheme: "dark",
} as CSSProperties;
