import type { KeyboardEvent, PointerEvent } from "react";

/**
 * La conversation se déplace comme une fenêtre : on tire sa tête, au doigt ou à
 * la souris. La poignée fait de même sans geste précis : flèches du clavier, ou
 * simple toucher pour changer de côté. Ici on ne donne que la place VOULUE ;
 * c'est le CSS (.chat-panel[data-volet]) qui la garde dans l'écran, clavier
 * sorti ou téléphone tourné.
 */
function placer(fenetre: HTMLElement, x: number, y: number) {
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
  const lache = new AbortController();
  const suivre = (m: globalThis.PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    const dx = m.clientX - clientX;
    const dy = m.clientY - clientY;
    if (!tiree) {
      if (Math.hypot(dx, dy) < 5) return; // un doigt posé tremble
      tiree = true;
      tete.setPointerCapture(pointerId);
    }
    placer(fenetre, left + dx, top + dy);
  };
  window.addEventListener("pointermove", suivre, { signal: lache.signal });
  const lacher = (m: globalThis.PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    lache.abort();
    setTimeout(() => (tiree = false)); // après le « click » de ce même geste
  };
  window.addEventListener("pointerup", lacher, { signal: lache.signal });
  window.addEventListener("pointercancel", lacher, { signal: lache.signal });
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
