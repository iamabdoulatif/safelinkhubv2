"use client";

/**
 * Ce que le bouton, la conversation et les pages partagent avec Noura : le
 * lecteur audio débloqué par un geste, le choix « mains libres », et le
 * formulaire ouvert à l'écran. Léger exprès : le bouton voyage sur toutes les
 * pages, la conversation seulement quand on l'ouvre.
 */

import { useEffect, useSyncExternalStore } from "react";
import type { Verbe } from "./agent-ui";

/** Un dixième de seconde de silence : 45 octets d'en-tête WAV, puis des 0x80. */
const SILENCE = `data:audio/wav;base64,UklGRkMDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YR8DAACA${"gICA".repeat(266)}`;

let audio: HTMLAudioElement | undefined;
export const lecteur = () => (audio ??= new Audio());

/** iOS ne laisse parler une page qu'après un son lancé PAR un geste, sur ce même lecteur. */
export function deverrouiller() {
  eveillee = true;
  prevenir();
  lecteur().src = SILENCE;
  lecteur().play().catch(() => {});
  if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

/** Peut-elle parler sans attendre un geste ? Beaucoup de navigateurs refusent le son d'une page à peine ouverte. */
export function sonPermis(): Promise<boolean> {
  lecteur().src = SILENCE;
  return lecteur().play().then(() => true, () => false);
}

/** Apparue seule dans l'auto-setup, elle écrit : ni son ni micro avant un premier geste de l'utilisateur. */
let eveillee = false;
export const useEveillee = () => useSyncExternalStore(abonner, () => eveillee, () => false);

const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((a) => a());
const abonner = (a: () => void) => {
  abonnes.add(a);
  return () => void abonnes.delete(a);
};

const CLE = "noura:mains-libres";
let mainsLibres: boolean | undefined;
function lireMainsLibres(): boolean {
  if (mainsLibres === undefined) {
    try {
      mainsLibres = localStorage.getItem(CLE) !== "0";
    } catch {
      mainsLibres = true; // stockage refusé : le choix vaut pour cette page
    }
  }
  return mainsLibres;
}
/** Conversation à voix haute : oui par défaut, et le choix est retenu sur l'appareil. */
export const useMainsLibres = () => useSyncExternalStore(abonner, lireMainsLibres, () => false);
export function choisirMainsLibres(oui: boolean) {
  mainsLibres = oui;
  try {
    localStorage.setItem(CLE, oui ? "1" : "0");
  } catch {
    /* idem */
  }
  prevenir();
}

const CLE_MINI = "noura:reduite";
let reduite: boolean | null | undefined;
function lireReduite(): boolean | null {
  if (reduite === undefined) {
    try {
      const vu = localStorage.getItem(CLE_MINI);
      reduite = vu === null ? null : vu === "1";
    } catch {
      reduite = null;
    }
  }
  return reduite;
}
/** Fenêtre réduite : le choix de l'utilisateur, ou `null` s'il n'en a pas fait. */
export const useReduite = () => useSyncExternalStore(abonner, lireReduite, () => null);
/** Le temps de montrer un bouton : sur cette page seulement, son choix retenu ne change pas. */
export function reduireIci() {
  reduite = true;
  prevenir();
}
export function choisirReduite(oui: boolean) {
  reduite = oui;
  try {
    localStorage.setItem(CLE_MINI, oui ? "1" : "0");
  } catch {
    /* idem */
  }
  prevenir();
}

/** Une case que Noura peut remplir. `ecrire` applique les règles de la page et rend le refus, s'il y en a un. */
export type ChampNoura = {
  id: string;
  libelle: string;
  /** Fonction : champ non contrôlé, lu au moment de la question. */
  valeur: string | (() => string);
  aide?: string;
  options?: string[];
  ecrire: (valeur: string) => string | void;
};
/** Le bouton principal de l'étape, que l'on peut aussi déclencher en disant « oui, <verbe> ». Jamais un paiement. */
export type ActionNoura = {
  libelle: string;
  verbe: Verbe;
  /** Ce que cela coupe : toujours dit avant d'accepter l'accord. */
  effet?: string;
  /** Bouton grisé : la raison, dite à la place. */
  bloque?: string;
  /** Rend une phrase s'il reste un geste à faire à l'écran. */
  faire: () => string | void;
};
export type FormulaireNoura = {
  /** Change = Noura annonce `bienvenue` (vide : elle se tait). */
  etape: string;
  bienvenue: string;
  /** Ce qui se passe à l'écran en ce moment, pour qu'elle puisse en parler. */
  etat?: string;
  champs: ChampNoura[];
  action?: ActionNoura;
};

/**
 * Une case de la page désignée par son `name`. On passe par le navigateur (et
 * l'événement « input ») : la case se remplit comme au clavier, qu'elle soit
 * tenue par React ou non.
 */
export function champDom(name: string, id: string, libelle: string, aide?: string): ChampNoura {
  const trouver = () => document.querySelector<HTMLInputElement>(`main input[name="${name}"]`);
  return {
    id,
    libelle,
    aide,
    valeur: () => trouver()?.value ?? "",
    ecrire(valeur) {
      const champ = trouver();
      if (!champ) return "Cette case n'est plus à l'écran.";
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(champ, valeur);
      champ.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}

/** Valide un formulaire de la page comme le ferait son bouton. `champ` : le sélecteur d'une de ses cases. */
export function envoyerPage(champ: string): string | void {
  const form = document.querySelector<HTMLInputElement>(`main ${champ}`)?.form;
  if (!form) return "Ce formulaire n'est plus à l'écran.";
  if (!form.reportValidity()) return "Il manque une case obligatoire : elle est signalée à l'écran.";
  form.requestSubmit();
}

let formulaire: FormulaireNoura | null = null;

/** Côté page : ce que l'utilisateur a sous les yeux, tenu à jour à chaque rendu. */
export function useFormulaireNoura(actuel: FormulaireNoura | null) {
  useEffect(() => {
    const change = formulaire?.etape !== actuel?.etape;
    formulaire = actuel;
    if (change) prevenir();
  });
  useEffect(
    () => () => {
      formulaire = null;
      prevenir();
    },
    [],
  );
}

export const formulaireOuvert = () => formulaire;
/** Côté conversation : l'étape ouverte, pour que Noura l'annonce quand elle change. */
export const useEtapeOuverte = () => useSyncExternalStore(abonner, () => formulaire?.etape ?? null, () => null);

/** Ce qui part avec la question : les cases et leurs valeurs, sans les fonctions. */
export function decrireFormulaire(phrase: (verbe: Verbe) => string) {
  const action = formulaire?.action;
  // En tête : le serveur coupe l'état à 600 caractères.
  const bouton = action && `Bouton de l'étape : « ${action.libelle} », ${action.bloque ? `bloqué : ${action.bloque}` : `à la voix : « ${phrase(action.verbe)} »`}`;
  return formulaire && {
    etape: formulaire.etape,
    etat: [bouton, formulaire.etat].filter(Boolean).join(" ; "),
    champs: formulaire.champs.map(({ id, libelle, valeur, aide, options }) => ({ id, libelle, valeur: typeof valeur === "function" ? valeur() : valeur, aide, options })),
  };
}

/**
 * Écrit les valeurs dans les cases, dans l'ORDRE DE LA PAGE : le nom du hotspot
 * propose le nom du Wi-Fi, que l'utilisateur vient peut-être aussi de dicter.
 */
export function remplirCases(valeurs: { champ: string; valeur: string }[]) {
  return (formulaire?.champs ?? []).flatMap((c) => {
    const voulu = valeurs.findLast((v) => v.champ === c.id);
    if (!voulu) return [];
    const erreur = c.ecrire(voulu.valeur);
    return [{ libelle: c.libelle, valeur: voulu.valeur, ...(erreur ? { erreur } : {}) }];
  });
}

const OUVRIR = "noura:ouvrir";
/** Depuis une page : ouvre la conversation à voix haute. À appeler dans le geste (le son en dépend). */
export function ouvrirNoura() {
  deverrouiller();
  choisirMainsLibres(true);
  window.dispatchEvent(new Event(OUVRIR));
}
let presente = false;
/** Noura n'est pas partout (site sans clé Mistral) : une page ne propose que ce qui peut s'ouvrir. */
export const useNouraPresente = () => useSyncExternalStore(abonner, () => presente, () => false);
export function useOuvertureNoura(actif: boolean, ouvrir: () => void) {
  useEffect(() => {
    if (!actif) return;
    presente = true;
    prevenir();
    window.addEventListener(OUVRIR, ouvrir);
    return () => {
      presente = false;
      prevenir();
      window.removeEventListener(OUVRIR, ouvrir);
    };
  }, [actif, ouvrir]);
}
