/**
 * Noura montre où toucher : elle entoure un bouton de la page, sans jamais
 * l'actionner. Seuls partent au serveur les NOMS des boutons visibles ; ni
 * image de l'écran, ni contenu de la page.
 */

import { placer } from "./deplacer";

const CLIQUABLES = "button, a[href], summary, [role=tab], input[type=submit]";
const MAX = 60;
/** Une ligne de liste ou de tableau porte un nom de client ou un code de ticket : elle ne part pas. Le menu et l'entretien d'un routeur ont des libellés fixes. */
const LIGNE = "li, tbody, article, [role=row]";
const LIGNE_SURE = 'nav, [aria-label="Entretien"]';

const nu = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Un numéro, un code ou une adresse n'est pas le nom d'un bouton. */
export const nomSur = (nom: string) => nom.length > 1 && nom.length <= 60 && !/@|\d{4,}/.test(nom);

const nommer = (e: HTMLElement) => (e.getAttribute("aria-label") ?? (e instanceof HTMLInputElement ? e.value : e.innerText) ?? "").replace(/\s+/g, " ").trim();
function visible(e: HTMLElement) {
  if (e.closest(".chat-panel, .noura-cible, [aria-hidden=true], [inert], :disabled")) return false;
  const { width, height, right } = e.getBoundingClientRect();
  return width > 0 && height > 0 && right > 0 && getComputedStyle(e).visibility === "visible";
}

/** Les boutons que l'utilisateur peut toucher, la page avant le menu. Un nom porté par plusieurs boutons ne désigne rien. */
function cibles(): Map<string, HTMLElement> {
  // Une fenêtre à valider est ouverte : le reste n'est plus à portée.
  const fenetre = [...document.querySelectorAll<HTMLElement>('dialog:modal, [aria-modal="true"]')].findLast((d) => !d.matches(".chat-panel") && d.getClientRects().length);
  const trouves = new Map<string, HTMLElement>();
  for (const zone of fenetre ? [[...fenetre.querySelectorAll<HTMLElement>(CLIQUABLES)].filter((e) => !e.closest(LIGNE))] : [
    [...document.querySelectorAll<HTMLElement>("main :is(" + CLIQUABLES + ")")].filter((e) => !e.closest(LIGNE) || e.closest(LIGNE_SURE)),
    [...document.querySelectorAll<HTMLElement>(":is(nav, header, aside) :is(" + CLIQUABLES + ")")].filter((e) => !e.closest("main")),
  ]) {
    const vus = new Map<string, HTMLElement | null>();
    for (const e of zone) {
      if (!visible(e)) continue;
      const nom = nommer(e);
      if (nomSur(nom)) vus.set(nom, vus.has(nom) ? null : e);
    }
    for (const [nom, e] of vus) if (e && !trouves.has(nom)) trouves.set(nom, e);
  }
  return trouves;
}

/** Ce qui part avec la question. */
export const decrireEcran = () => ({ page: location.pathname, boutons: [...cibles().keys()].slice(0, MAX) });

/** Le nom exact, à un accent près ; à défaut le seul qui le contient. */
export function choisir(noms: readonly string[], voulu: string): string | undefined {
  const v = nu(voulu);
  if (!v) return;
  const exact = noms.find((n) => nu(n) === v);
  if (exact) return exact;
  const proches = noms.filter((n) => nu(n).includes(v));
  return proches.length === 1 ? proches[0] : undefined;
}

type Boite = { left: number; top: number; width: number; height: number };
const touche = (a: Boite, b: Boite) => a.left < b.left + b.width + 8 && b.left < a.left + a.width + 8 && a.top < b.top + b.height + 8 && b.top < a.top + a.height + 8;
/** Où mettre la conversation pour découvrir la cible ; `null` : nulle part, `undefined` : elle ne gêne pas. */
export function placeLibre(fenetre: Boite, cible: Boite, large: number, haut: number): { left: number; top: number } | null | undefined {
  if (!touche(fenetre, cible)) return undefined;
  const { left, top, width, height } = fenetre;
  const [droite, bas] = [large - width - 8, haut - height - 8];
  return [{ left: left + width / 2 < large / 2 ? droite : 8, top }, { left, top: 8 }, { left, top: bas }, { left: 8, top: 8 }, { left: droite, top: 8 }]
    .find((p) => p.left >= 0 && p.top >= 0 && !touche({ ...p, width, height }, cible)) ?? null;
}

let arreter: (() => void) | undefined;
/** Retire l'anneau, et abandonne une recherche en cours. */
export const cesserDeMontrer = () => arreter?.();

/**
 * Entoure le bouton, l'amène à l'écran et écarte la conversation. `page` : on
 * vient d'y aller, on attend qu'elle s'affiche. Rend `false` s'il n'y est pas.
 * L'anneau part quand on touche le bouton, change de page, ou après 40 s.
 */
export async function montrerBouton(voulu: string, reduire: () => void, page?: string): Promise<boolean> {
  cesserDeMontrer();
  const lache = new AbortController();
  const { signal } = lache;
  arreter = () => lache.abort();
  const trouver = () => {
    if (page && location.pathname !== page) return;
    const vus = cibles();
    const nom = choisir([...vus.keys()], voulu);
    return nom === undefined ? undefined : vus.get(nom);
  };
  let cible = trouver();
  for (const limite = Date.now() + (page ? 8_000 : 0); !cible && Date.now() < limite && !signal.aborted; cible = trouver()) {
    await new Promise((r) => setTimeout(r, 250));
  }
  if (signal.aborted) return true; // remplacée : plus personne n'attend la réponse
  if (!cible) return false;

  const choisie = cible;
  const doux = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  choisie.scrollIntoView({ block: "center", inline: "center", behavior: doux ? "smooth" : "auto" });
  const anneau = document.createElement("div");
  anneau.className = "theme-slate noura-cible";
  anneau.setAttribute("aria-hidden", "true");
  document.body.append(anneau);
  // Au-dessus de tout, même d'une fenêtre modale (Safari 17 et plus ; sinon le z-index suffit presque toujours).
  if ("showPopover" in anneau) {
    anneau.popover = "manual";
    anneau.showPopover();
  }
  const depart = location.pathname;
  const debut = Date.now();
  let reduite = false;
  const suivre = () => {
    if (signal.aborted) return;
    if (!choisie.isConnected || location.pathname !== depart || Date.now() - debut > 40_000) return lache.abort();
    const { left, top, width, height } = choisie.getBoundingClientRect();
    anneau.style.cssText = `left:${left - 6}px;top:${top - 6}px;width:${width + 12}px;height:${height + 12}px`;
    // Les premières secondes seulement : ensuite, la place de la conversation est à l'utilisateur.
    const fenetre = Date.now() - debut < 2_500 ? document.querySelector<HTMLElement>(".chat-panel[open]") : null;
    if (fenetre) {
      const place = fenetre.matches(":modal") ? null : placeLibre(fenetre.getBoundingClientRect(), { left, top, width, height }, innerWidth, innerHeight);
      if (place) placer(fenetre, place.left, place.top);
      else if (place === null && !reduite) {
        reduite = true;
        reduire();
      }
    }
    requestAnimationFrame(suivre);
  };
  signal.addEventListener("abort", () => anneau.remove(), { once: true });
  choisie.addEventListener("click", () => lache.abort(), { signal });
  suivre();
  return true;
}
