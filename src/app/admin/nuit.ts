import type { CSSProperties } from "react";

/* La bande sombre réemploie les composants clairs de l'admin (sélecteur de
   dates, champs) : on retourne leurs jetons au lieu de les redessiner. */
export const NUIT = {
  "--ink": "#ffffff",
  "--ink-soft": "#B8AFC4",
  "--paper": "#2A2333",
  "--clay": "#352D40",
  "--line": "#453A54",
  "--line-soft": "#0E0A12",
  "--line-strong": "#8B7F9A",
  colorScheme: "dark",
} as CSSProperties;
