import type { atelierFr } from "@/lib/i18n/admin/atelier";
import type { AtelierText } from "./ModuleGrid";

/** Les fonctions du dictionnaire ne passent pas la frontière serveur/client : on ne prend que les chaînes. */
export function boardText(t: typeof atelierFr): AtelierText {
  const { search, searchPlaceholder, filter, all, available, planned, noResult, clear, state, open, plannedAction, categories, modules } = t;
  return { search, searchPlaceholder, filter, all, available, planned, noResult, clear, state, open, plannedAction, categories, modules };
}
