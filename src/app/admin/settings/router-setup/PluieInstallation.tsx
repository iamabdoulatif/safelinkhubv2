"use client";

import { useEffect, useRef } from "react";

/**
 * Décor de l'écran d'installation : une pluie de signes dont certaines colonnes
 * SONT les étapes. En cours, la colonne tombe plus vite et plus claire ;
 * appliquée, elle se fige sur sa valeur et son immeuble s'allume. Rien n'y est
 * dit qui ne soit aussi dans la liste des étapes : le dessin est masqué aux
 * lecteurs d'écran.
 */
export type ColonnePluie = { key: string; state: "ok" | "pending" | "busy" | "fail"; value: string };

const SIGNES = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789";
const CASE_L = 16;
const CASE_H = 18;
const IMAGE_MS = 60;
const TETE = "#effee9";
const VIF = "#c0fa9f";
const VERT = "#4ac05b";
const ETEINT = "#2b5a33";
const ERREUR = "#ff8a7a";

/** Bruit stable : même colonne, même rang, même signe d'une image à l'autre. */
const bruit = (a: number, b: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function dessiner(
  ctx: CanvasRenderingContext2D,
  l: number,
  h: number,
  colonnes: ColonnePluie[],
  t: number,
) {
  ctx.clearRect(0, 0, l, h);
  const n = Math.floor(l / CASE_L);
  const ville = Math.round(h * 0.34);
  const rangs = Math.ceil(h / CASE_H);
  // Rangs lisibles au-dessus du plus haut immeuble.
  const libres = Math.max(1, Math.floor((h - ville) / CASE_H) - 1);
  const etapes = new Map(
    colonnes.map((c, i) => [Math.floor(((i + 0.5) * n) / colonnes.length), c]),
  );

  ctx.font = `15px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let x = 0; x < n; x++) {
    const etape = etapes.get(x);
    const cx = x * CASE_L + CASE_L / 2;
    if (etape?.state === "ok") {
      ctx.globalAlpha = 1;
      const lettres = [...etape.value];
      const vues = lettres.length > libres ? [...lettres.slice(0, libres - 1), "…"] : lettres;
      vues.forEach((s, r) => {
        ctx.fillStyle = r === vues.length - 1 ? TETE : VIF;
        ctx.fillText(s, cx, (r + 1) * CASE_H);
      });
      continue;
    }
    const enCours = etape?.state === "busy";
    const echec = etape?.state === "fail";
    // Une case d'air de chaque côté d'une valeur figée, pour la lire.
    if (!etape && (etapes.get(x - 1)?.state === "ok" || etapes.get(x + 1)?.state === "ok")) continue;
    const traine = enCours || echec ? 16 : 6 + Math.floor(bruit(x, 1) * 9);
    const vitesse = enCours ? 14 : 2.5 + bruit(x, 2) * 5;
    const tete = Math.floor((bruit(x, 3) * 60 + t * vitesse) % (rangs + traine));
    for (let k = 0; k < traine; k++) {
      const r = tete - k;
      if (r < 0 || r > rangs) continue;
      const fondu = 1 - k / traine;
      ctx.globalAlpha = enCours || echec ? fondu : fondu * 0.5;
      ctx.fillStyle = echec ? ERREUR : k === 0 && (enCours || !etape) ? TETE : enCours ? VIF : VERT;
      ctx.fillText(SIGNES[Math.floor(bruit(x, r + Math.floor(t * 2) * (k < 2 ? 1 : 0)) * SIGNES.length)], cx, r * CASE_H);
    }
  }

  // La ville : un immeuble par étape, monté quand elle est appliquée.
  const pas = l / Math.max(1, colonnes.length);
  colonnes.forEach((c, i) => {
    const largeur = pas * 0.58;
    const fond = largeur * 0.28;
    const plein = ville * (0.5 + bruit(i, 7) * 0.32);
    const haut = c.state === "busy" ? plein * (0.35 + 0.65 * ((t * 0.25) % 1)) : plein;
    const x0 = i * pas + (pas - largeur - fond) / 2;
    const y0 = h - 1;
    const y1 = y0 - haut;
    ctx.globalAlpha = 1;
    // Fond noir : la pluie passe derrière.
    ctx.fillStyle = "#010101";
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0, y1);
    ctx.lineTo(x0 + fond, y1 - fond * 0.6);
    ctx.lineTo(x0 + largeur + fond, y1 - fond * 0.6);
    ctx.lineTo(x0 + largeur + fond, y0);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.state === "ok" ? VIF : c.state === "busy" ? VERT : c.state === "fail" ? ERREUR : ETEINT;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0, y1);
    ctx.lineTo(x0 + largeur, y1);
    ctx.lineTo(x0 + largeur + fond, y1 - fond * 0.6);
    ctx.moveTo(x0 + largeur, y1);
    ctx.lineTo(x0 + largeur, y0);
    ctx.stroke();
    // Trame : étages et travées.
    ctx.globalAlpha = c.state === "ok" ? 0.55 : 0.4;
    ctx.beginPath();
    for (let y = y1 + 9; y < y0; y += 9) {
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + largeur, y);
      ctx.lineTo(x0 + largeur + fond, y - fond * 0.6);
    }
    for (let v = 1; v < 4; v++) {
      ctx.moveTo(x0 + (largeur * v) / 4, y1);
      ctx.lineTo(x0 + (largeur * v) / 4, y0);
    }
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

export default function PluieInstallation({
  colonnes,
  anime,
  className = "",
}: {
  colonnes: ColonnePluie[];
  /** La pluie ne tombe que pendant le travail : finie ou en échec, elle se fige. */
  anime: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Une chaîne plutôt que le tableau : l'écran se redessine chaque seconde
  // (chronomètre) sans relancer l'animation.
  const cle = JSON.stringify(colonnes);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const cols: ColonnePluie[] = JSON.parse(cle);
    const calme = window.matchMedia("(prefers-reduced-motion: reduce)");
    let image = 0;
    let dernier = 0;
    let visible = true;

    const peindre = (ms: number) => {
      const l = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!l || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(l * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(l * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dessiner(ctx, l, h, cols, ms / 1000);
    };
    const boucle = (ms: number) => {
      if (ms - dernier >= IMAGE_MS) {
        dernier = ms;
        peindre(ms);
      }
      image = requestAnimationFrame(boucle);
    };
    const relancer = () => {
      cancelAnimationFrame(image);
      if (anime && visible && !calme.matches) image = requestAnimationFrame(boucle);
      else peindre(performance.now());
    };

    const taille = new ResizeObserver(() => peindre(performance.now()));
    taille.observe(canvas);
    // Hors de l'écran, rien ne tourne : l'installation dure, la batterie non.
    const vue = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      relancer();
    });
    vue.observe(canvas);
    calme.addEventListener("change", relancer);
    relancer();
    return () => {
      cancelAnimationFrame(image);
      taille.disconnect();
      vue.disconnect();
      calme.removeEventListener("change", relancer);
    };
  }, [cle, anime]);

  // Hors flux : la taille interne du dessin ne doit pas pousser celle du cadre.
  return (
    <div aria-hidden="true" className={`relative ${className}`}>
      <canvas ref={ref} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
