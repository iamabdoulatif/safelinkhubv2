import type { KeyboardEvent, PointerEvent } from "react";

/**
 * La conversation se déplace comme une fenêtre : on tire sa tête, au doigt ou à
 * la souris. La poignée fait de même sans geste précis : flèches du clavier, ou
 * simple toucher pour changer de côté. Ici on ne donne que la place VOULUE ;
 * c'est le CSS (.chat-panel[data-volet]) qui la garde dans l'écran, clavier
 * sorti ou téléphone tourné.
 */
export function placer(fenetre: HTMLElement, x: number, y: number) {
  fenetre.dataset.deplace = "";
  fenetre.style.setProperty("--chat-x", `${x}px`);
  fenetre.style.setProperty("--chat-y", `${y - (window.visualViewport?.offsetTop ?? 0)}px`);
}

/** Relâcher la poignée après l'avoir tirée n'est pas un toucher. */
let tiree = false;

export function tirer(e: PointerEvent<HTMLElement>) {
  const tete = e.currentTarget;
  const fenetre = tete.closest<HTMLElement>("[data-volet]");
  tiree = false;
  if (!fenetre || e.button !== 0 || (e.target as Element).closest("button:not([data-poignee])")) return;
  const { left, top } = fenetre.getBoundingClientRect();
  const { pointerId, clientX, clientY } = e;
  suivreDoigt(
    pointerId,
    (m) => {
      const dx = m.clientX - clientX;
      const dy = m.clientY - clientY;
      if (!tiree) {
        if (Math.hypot(dx, dy) < 5) return; // un doigt posé tremble
        tiree = true;
        tete.setPointerCapture(pointerId);
      }
      placer(fenetre, left + dx, top + dy);
    },
    () => setTimeout(() => (tiree = false)), // après le « click » de ce même geste
  );
}

/** Suit ce doigt-là, ou cette souris, jusqu'à ce qu'il lâche. */
function suivreDoigt(pointerId: number, suivre: (m: globalThis.PointerEvent) => void, lacher: () => void) {
  const lache = new AbortController();
  const { signal } = lache;
  const leSien = (faire: (m: globalThis.PointerEvent) => void) => (m: globalThis.PointerEvent) => {
    if (m.pointerId === pointerId) faire(m);
  };
  const fin = leSien(() => {
    lache.abort();
    lacher();
  });
  window.addEventListener("pointermove", leSien(suivre), { signal });
  window.addEventListener("pointerup", fin, { signal });
  window.addEventListener("pointercancel", fin, { signal });
}

const PAS = 32;
const FLECHES: Record<string, [number, number]> = { ArrowLeft: [-PAS, 0], ArrowRight: [PAS, 0], ArrowUp: [0, -PAS], ArrowDown: [0, PAS] };

export function pousser(e: KeyboardEvent<HTMLElement>) {
  const fenetre = e.currentTarget.closest<HTMLElement>("[data-volet]");
  const sens = FLECHES[e.key];
  if (!fenetre || !sens) return;
  e.preventDefault();
  const { left, top } = fenetre.getBoundingClientRect();
  placer(fenetre, left + sens[0], top + sens[1]);
}

/** De l'autre côté : gauche ou droite s'il y a la place, sinon haut ou bas (téléphone). */
export function autreCote(e: { currentTarget: HTMLElement }) {
  const fenetre = e.currentTarget.closest<HTMLElement>("[data-volet]");
  if (!fenetre || tiree) return;
  const { left, top, width, height } = fenetre.getBoundingClientRect();
  const { innerWidth: large, innerHeight: haut } = window;
  if (large - width > 160) placer(fenetre, left + width / 2 < large / 2 ? large : 0, top);
  else placer(fenetre, left, top + height / 2 < haut / 2 ? haut : 0);
}

/* ---- Taille : par le coin en haut à gauche ; le coin opposé ne bouge pas. ---- */

const TAILLE = "noura:taille";
/** En dessous, les boutons se chevauchent ; au-dessus, elle cache la page. */
export const borner = (l: number, h: number): [number, number] => [Math.round(Math.min(Math.max(l, 288), 640)), Math.round(Math.min(Math.max(h, 288), 900))];

/** Sur la page entière : l'auto-setup se pousse d'autant (globals.css). */
function poser(l: number, h: number) {
  const racine = document.documentElement.style;
  racine.setProperty("--noura-l", `${l}px`);
  racine.setProperty("--noura-h", `${h}px`);
}
function tailler(fenetre: HTMLElement, droite: number, bas: number, voulu: [number, number]) {
  const [l, h] = borner(...voulu);
  poser(l, h);
  if ("deplace" in fenetre.dataset) placer(fenetre, droite - l, bas - h);
}
function retenir(fenetre: HTMLElement) {
  const { width, height } = fenetre.getBoundingClientRect();
  try {
    localStorage.setItem(TAILLE, JSON.stringify([width, height]));
  } catch {
    /* stockage refusé : la taille vaut pour cette page */
  }
}
/** La taille choisie la dernière fois sur cet appareil. */
export function reprendreTaille() {
  try {
    const [l, h] = JSON.parse(localStorage.getItem(TAILLE) ?? "[]");
    if (l > 0 && h > 0) poser(...borner(l, h));
  } catch {
    /* illisible : taille d'office */
  }
}
/** Double-clic sur le coin : retour à la taille d'office. */
export function tailleDOffice() {
  document.documentElement.style.removeProperty("--noura-l");
  document.documentElement.style.removeProperty("--noura-h");
  try {
    localStorage.removeItem(TAILLE);
  } catch {
    /* idem */
  }
}
export function etirer(e: PointerEvent<HTMLElement>) {
  const fenetre = e.currentTarget.closest<HTMLElement>("[data-volet]");
  if (!fenetre || e.button !== 0) return;
  e.stopPropagation();
  const { left, top, right, bottom } = fenetre.getBoundingClientRect();
  const [dx, dy] = [e.clientX - left, e.clientY - top];
  let bouge = false;
  suivreDoigt(
    e.pointerId,
    (m) => {
      bouge = true;
      tailler(fenetre, right, bottom, [right - m.clientX + dx, bottom - m.clientY + dy]);
    },
    () => bouge && retenir(fenetre),
  );
}
export function etirerAuClavier(e: KeyboardEvent<HTMLElement>) {
  const fenetre = e.currentTarget.closest<HTMLElement>("[data-volet]");
  const sens = FLECHES[e.key];
  if (!fenetre || !sens) return;
  e.preventDefault();
  const { width, height, right, bottom } = fenetre.getBoundingClientRect();
  tailler(fenetre, right, bottom, [width - sens[0], height - sens[1]]);
  retenir(fenetre);
}
