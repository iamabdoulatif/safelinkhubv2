/** Lecture des arguments écrits par le modèle : jamais supposés bien formés. */

import type { Formulaire } from "./chat-request";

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

/**
 * Les cases que le modèle veut remplir, vérifiées contre le formulaire ouvert :
 * case inconnue ou choix hors liste, il reçoit l'erreur et se corrige. « bamba
 * wifi » dicté vaut le choix « BAMBA-WIFI ».
 */
export function lireRemplissage(formulaire: Formulaire, valeurs: unknown) {
  const remplies: { champ: string; valeur: string }[] = [];
  const refus: string[] = [];
  for (const v of (Array.isArray(valeurs) ? valeurs : []).slice(0, 30) as Record<string, unknown>[]) {
    const champ = formulaire.champs.find((c) => c.id === v?.champ);
    const valeur = typeof v?.valeur === "number" ? String(v.valeur) : readText(v?.valeur, 200);
    if (!champ) refus.push(`Case inconnue : ${readText(v?.champ, 40) || "?"}.`);
    else if (champ.options.length === 0) remplies.push({ champ: champ.id, valeur });
    else {
      const choix = champ.options.find((o) => o === valeur) ?? champ.options.find((o) => nu(o) === nu(valeur));
      if (choix) remplies.push({ champ: champ.id, valeur: choix });
      else refus.push(`« ${valeur} » n'est pas un choix de « ${champ.libelle} » : ${champ.options.join(", ")}.`);
    }
  }
  return { remplies, refus };
}

/** Une durée qu'on lit d'un coup d'œil ; « 19440 min » ne dit rien à personne. */
export function ilYa(date: Date | null, maintenant = Date.now()): string {
  if (!date) return "inconnu";
  const min = Math.max(0, Math.round((maintenant - date.getTime()) / 60_000));
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} jours`;
}

/**
 * Tunnel WireGuard sans signe de vie depuis dix minutes (`null` : jamais). Vivant,
 * il se manifeste toutes les deux à trois minutes. `undefined` : relais illisible,
 * on ne conclut rien.
 */
export const tunnelMuet = (dernier: number | null | undefined, maintenant = Date.now()) =>
  dernier !== undefined && (dernier === null || maintenant - dernier > 10 * 60_000);
