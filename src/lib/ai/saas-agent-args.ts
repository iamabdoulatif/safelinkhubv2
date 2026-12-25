/** Lecture des arguments écrits par le modèle : jamais supposés bien formés. */

import type { Ecran, Formulaire } from "./chat-request";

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

/**
 * Un nom tel qu'il SONNE, pour rapprocher ce que le micro a écrit : gb/b, kp/p,
 * dj/di/j, ou/w, c/k, lettres doublées et h muets se valent.
 */
const son = (nom: string) =>
  nu(nom)
    .replace(/hotspot|hspt/g, "").replace(/wifi/g, "")
    .replace(/gb/g, "b").replace(/kp/g, "p").replace(/dj|di(?=[aeou])|dy|g(?=[ei])/g, "j")
    .replace(/ph/g, "f").replace(/ch/g, "x").replace(/h/g, "").replace(/gn/g, "ni")
    .replace(/c(?=[eiy])/g, "s").replace(/qu|q|c/g, "k").replace(/e?au/g, "o").replace(/ou|w/g, "u").replace(/ai|ei/g, "e").replace(/y/g, "i")
    .replace(/(.)\1+/g, "$1");

/** Les routeurs dont le nom contient la demande ; un nom exact l'emporte, et à défaut un nom qui sonne pareil. Demande vide : tous. */
export function filtrerRouteurs<T extends { name: string }>(routeurs: readonly T[], demande: string): readonly T[] {
  const voulu = nu(demande);
  if (!voulu) return routeurs;
  const exacts = routeurs.filter((r) => nu(r.name) === voulu);
  if (exacts.length) return exacts;
  const contenus = routeurs.filter((r) => nu(r.name).includes(voulu));
  const dit = son(demande);
  if (contenus.length || dit.length < 3) return contenus;
  const pareils = routeurs.filter((r) => son(r.name) === dit);
  return pareils.length ? pareils : routeurs.filter((r) => son(r.name).includes(dit));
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

/**
 * Le bouton à montrer. Sur la page ouverte, il doit exister : inventé, le modèle
 * reçoit la vraie liste. Ailleurs, on ne peut pas le vérifier d'ici ; c'est la
 * page qui dira, une fois ouverte, si elle le trouve.
 */
export function resoudreMontrer(ecran: Ecran | null, voulu: string, page: string): { bouton: string; page?: string } | { erreur: string; boutons?: string[] } {
  if (!voulu) return { erreur: "Quel bouton ?" };
  const exact = ecran?.boutons.find((b) => nu(b) === nu(voulu));
  if (page && page !== ecran?.page) {
    // « Forfaits » de /admin/packages : le lien du menu est déjà sous ses yeux. Pas pour une fiche : ce serait celle d'un autre routeur.
    return exact && !page.startsWith("/admin/router/") ? { bouton: exact } : { bouton: voulu, page };
  }
  if (!ecran) return { erreur: "Écran inconnu : donne la page où se trouve ce bouton." };
  const proches = ecran.boutons.filter((b) => nu(voulu) && nu(b).includes(nu(voulu)));
  const bouton = exact ?? (proches.length === 1 ? proches[0] : undefined);
  return bouton ? { bouton } : { erreur: `Pas un seul bouton « ${voulu} » sur la page ouverte. Prends-en un de la liste, ou donne la page où il se trouve.`, boutons: ecran.boutons };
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
