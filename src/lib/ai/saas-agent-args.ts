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
