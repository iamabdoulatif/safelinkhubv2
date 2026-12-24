/** Lecture des arguments écrits par le modèle : jamais supposés bien formés. */

export function readText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Fenêtre en heures, bornée à une semaine ; 24 h par défaut. */
export function readHours(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 168) : 24;
}

/** Mots utiles d'une question : la recherche du site prend une expression, pas une phrase. */
export function keywords(question: string): string[] {
  const words = question.toLowerCase().match(/[\p{L}\p{N}-]{4,}/gu) ?? [];
  return [...new Set(words)].filter((w) => !["comment", "faire", "avec", "pour", "dans", "mon", "mes", "quoi", "est-ce"].includes(w)).slice(0, 5);
}

const nu = (nom: string) => nom.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Les routeurs dont le nom contient la demande ; un nom exact l'emporte. Demande vide : tous. */
export function filtrerRouteurs<T extends { name: string }>(routeurs: readonly T[], demande: string): readonly T[] {
  const voulu = nu(demande);
  if (!voulu) return routeurs;
  const exacts = routeurs.filter((r) => nu(r.name) === voulu);
  return exacts.length ? exacts : routeurs.filter((r) => nu(r.name).includes(voulu));
}

/**
 * Le routeur nommé par l'utilisateur, souvent À L'ORAL : « hspt adja » vaut
 * « HSPT-ADJA ». Plusieurs ou aucun : `null`, l'appelant montre les candidats.
 */
export function trouverRouteur<T extends { name: string }>(routeurs: readonly T[], demande: string): T | null {
  const proches = filtrerRouteurs(routeurs, demande);
  return proches.length === 1 ? proches[0] : null;
}
