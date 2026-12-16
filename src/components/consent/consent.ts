"use client";

// Consentement cookies : un seul choix par navigateur, gardé 6 mois dans
// localStorage (« slh_consent »), puis redemandé. Les traceurs NON nécessaires
// (mesure d'audience, publicité) ne se chargent qu'après accord explicite —
// AnalyticsScripts lit useConsent(). Fermer le bandeau = refuser.

import { useSyncExternalStore } from "react";

export type Consent = { v: 1; analytics: boolean; marketing: boolean; at: number };

const KEY = "slh_consent";
const CHANGE = "slh-consent";
export const OPEN_EVENT = "slh-open-consent";
const SIX_MONTHS = 1000 * 60 * 60 * 24 * 182;

/** Choix enregistré encore valide, sinon null. Pure sur la chaîne stockée. */
export function parseConsent(raw: string | null, now = Date.now()): Consent | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<Consent>;
    if (c.v !== 1 || typeof c.at !== "number" || now - c.at > SIX_MONTHS) return null;
    return { v: 1, analytics: c.analytics === true, marketing: c.marketing === true, at: c.at };
  } catch {
    return null;
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveConsent(choice: { analytics: boolean; marketing: boolean }): void {
  const before = parseConsent(read());
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, ...choice, at: Date.now() }));
  } catch {
    // stockage bloqué : le choix vaut pour la page en cours seulement
  }
  // Un script déjà chargé ne se décharge pas : retirer un accord recharge la page.
  if ((before?.analytics && !choice.analytics) || (before?.marketing && !choice.marketing)) {
    window.location.reload();
    return;
  }
  window.dispatchEvent(new Event(CHANGE));
}

/** Rouvre le panneau de choix (lien « Gérer les cookies »). */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGE, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGE, cb);
    window.removeEventListener("storage", cb);
  };
}

/** undefined = pas encore lu (rendu serveur), null = aucun choix valide. */
export function useConsent(): Consent | null | undefined {
  const raw = useSyncExternalStore(subscribe, read, () => undefined);
  return raw === undefined ? undefined : parseConsent(raw);
}
