"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Words from "./Words";
import { captionAt, FRAME_COUNT, frameAt, frameRect, LENGTH, nextFrame, openingOut, type Place, sceneAt, SCENES, sharpFrame } from "./film-timeline";

/**
 * Film du hero : le défilement est le bouton de lecture.
 *
 * La scène est « épinglée » pendant une douzaine d'écrans. Chaque position de
 * défilement donne UNE image d'une séquence WebP, dessinée sur un canvas :
 * piloter `video.currentTime` saccade sur Safari/iOS. En remontant, on relit
 * tout à l'envers. Le rythme et le cadrage sont dans film-timeline.ts.
 *
 * ORDINATEUR : 330 images en 1920 px, et la 4K à l'arrêt.
 * TÉLÉPHONE ET TABLETTE : la même histoire, une image sur deux en 1440 px,
 * cadrée sous le texte.
 * MOUVEMENT RÉDUIT, ÉCONOMIE DE DONNÉES, RÉSEAU 2G : l'image d'ouverture et les
 * scènes en texte, sans rien épingler.
 */
export type FilmStage = { title: string; text: string; parts?: readonly string[] };
export type FilmLabels = { scroll: string; skip: string; steps: string };
/** Une séquence : nombre d'images et chemin, `{i}` remplacé par le numéro sur 3 chiffres. */
export type FilmSet = { count: number; path: string };

type Mode = "poster" | "scrub";

/**
 * Dix images par seconde au plus. Cloudflare coupe une adresse IP au-delà de 300
 * requêtes en 10 s, et tout un Wi-Fi partage la même : le portail captif avec.
 */
const REQUEST_GAP = 100;
/** Vert forêt (--slate-deep) : le film est exporté sur ce même fond. */
const BACKGROUND = "#102F20";
const CLEAR = "rgba(16,47,32,0)";
/** Souris et grand écran : la séquence complète. */
const DESKTOP = "(min-width: 1024px) and (orientation: landscape) and (pointer: fine)";

const file = (set: FilmSet, i: number) => set.path.replace("{i}", String(i + 1).padStart(3, "0"));

/** Où vit chaque phrase, là où l'image est vide. Sur téléphone, toujours en haut. */
const PLACE: Record<Place, string> = {
  haut: "lg:inset-x-0 lg:top-24 lg:mx-auto lg:max-w-none lg:text-center",
  gauche: "lg:right-auto lg:left-[5vw] lg:top-1/2 lg:-translate-y-1/2 lg:max-w-[36vw]",
  droite: "lg:left-auto lg:right-[4vw] lg:top-1/2 lg:-translate-y-1/2 lg:max-w-[34vw]",
  "haut-gauche": "lg:right-auto lg:left-[5vw] lg:top-28 lg:max-w-[30vw]",
  "bas-gauche": "lg:right-auto lg:left-[5vw] lg:top-auto lg:bottom-24 lg:max-w-[40vw]",
  final: "lg:inset-x-0 lg:top-24 lg:mx-auto lg:max-w-none lg:text-center",
};
/** Voile du côté du texte, pour qu'il reste net sur n'importe quelle image. */
const VEIL: Record<Place, string> = {
  haut: "",
  gauche: "lg:bg-[linear-gradient(90deg,rgba(16,47,32,.92),rgba(16,47,32,.72)_30%,rgba(16,47,32,0)_56%)]",
  droite: "lg:bg-[linear-gradient(270deg,rgba(16,47,32,.92),rgba(16,47,32,.72)_28%,rgba(16,47,32,0)_52%)]",
  "haut-gauche": "lg:bg-[linear-gradient(90deg,rgba(16,47,32,.92),rgba(16,47,32,.72)_30%,rgba(16,47,32,0)_58%)]",
  "bas-gauche": "lg:bg-[linear-gradient(20deg,rgba(16,47,32,.96)_12%,rgba(16,47,32,.8)_30%,rgba(16,47,32,0)_58%)]",
  final: "",
};

export default function ScrollFilm({
  full,
  sharp: sharpSet,
  light,
  stages,
  labels,
  afterId,
  children,
  finale,
}: {
  full: FilmSet;
  /** Mêmes numéros que `full`, en 3840 px : une image sur deux, montrée quand le défilement s'arrête. */
  sharp: FilmSet;
  /** La séquence des téléphones et tablettes. */
  light: FilmSet;
  /** Un texte par scène, dans l'ordre de SCENES. */
  stages: FilmStage[];
  labels: FilmLabels;
  /** Ancre du contenu qui suit le film, pour « passer l'animation ». */
  afterId: string;
  /** Bloc d'ouverture : titre, texte, inscription (rendu côté serveur). */
  children: ReactNode;
  /** Boutons de la dernière scène. */
  finale: ReactNode;
}) {
  const [mode, setMode] = useState<Mode | null>(null); // null : rendu serveur, avant de connaître l'appareil
  const [scene, setScene] = useState(-1); // -1 = ouverture ou trajet
  const [opened, setOpened] = useState(true);
  const [formFocused, setFormFocused] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const openingRef = useRef<HTMLDivElement>(null);
  const captionRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Choix du mode, APRÈS le montage : le serveur rend toujours l'image d'ouverture.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const saveData = !!net?.saveData || /2g/.test(net?.effectiveType ?? "");
    const nextMode: Mode = reduced || saveData ? "poster" : "scrub";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dépend de l'appareil, inconnu au rendu serveur
    setMode(nextMode);
  }, []);

  useEffect(() => {
    if (mode !== "scrub") return;
    const canvas = canvasRef.current;
    const section = sectionRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !section || !ctx) return;

    const desktop = window.matchMedia(DESKTOP).matches;
    const set = desktop ? full : light;
    const last = set.count - 1;
    /** Images décodées gardées en mémoire (≈ 7 Mo chacune sur ordinateur, 4 sur téléphone). */
    const decodedMax = desktop ? 24 : 12;
    const toSet = (s: number) => (frameAt(s) / (FRAME_COUNT - 1)) * last;

    const requested = new Set<number>();
    const blobs = new Map<number, Blob>();
    const decoded = new Map<number, ImageBitmap>();
    const decoding = new Set<number>();
    const abort = new AbortController();
    let goal = 0; // position voulue par le défilement, en hauteurs d'écran
    let shown = -1; // position affichée, qui la rejoint en douceur
    let direction: 1 | -1 = 1;
    let raf = 0;
    let before = 0;
    let decodedAt = -1;
    let sharp: { i: number; bitmap: ImageBitmap } | undefined; // une seule en mémoire (≈ 27 Mo)
    let sharpAbort: AbortController | undefined;
    let restTimer = 0;
    const wanted = () => toSet(goal);

    /** À l'arrêt : la même image en 4K, si l'écran a de quoi la montrer et le réseau de quoi la porter. */
    const sharpen = async () => {
      const slow = /2g|3g/.test((navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "");
      const i = sharpFrame(wanted(), set.count);
      if (!desktop || slow || !ready || sharp?.i === i || frameRect(goal, canvas.clientWidth, canvas.clientHeight).width * Math.min(window.devicePixelRatio || 1, 2) < 2100) return;
      sharpAbort = new AbortController();
      try {
        const res = await fetch(file(sharpSet, i), { signal: sharpAbort.signal });
        if (!res.ok) return;
        const bitmap = await createImageBitmap(await res.blob());
        if (abort.signal.aborted || sharpFrame(wanted(), set.count) !== i) return bitmap.close();
        sharp?.bitmap.close();
        sharp = { i, bitmap };
        schedule();
      } catch {
        // Reparti avant la fin, ou réseau coupé : l'image normale reste en place.
      }
    };

    let nextAt = 0; // heure à partir de laquelle la prochaine image peut partir
    const load = async (): Promise<void> => {
      const now = performance.now();
      const at = Math.max(now, nextAt);
      nextAt = at + REQUEST_GAP;
      if (at > now) await new Promise((r) => window.setTimeout(r, at - now));
      const i = nextFrame(set.count, Math.round(wanted()), direction, (n) => requested.has(n));
      if (i === undefined || abort.signal.aborted) return;
      requested.add(i);
      try {
        const res = await fetch(file(set, i), { signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        blobs.set(i, await res.blob());
        decodeNear();
      } catch {
        if (abort.signal.aborted) return;
        // Réseau instable ou serveur qui refuse : tout le film souffle avant de redemander.
        requested.delete(i);
        nextAt = Math.max(nextAt, performance.now() + 10_000);
      }
      return load();
    };
    let loaders = 0;
    // Rien du film avant la fin du chargement de la page, sauf si l'on défile déjà.
    let ready = document.readyState === "complete";
    const fill = () => {
      if (!ready && goal === 0) return;
      while (loaders < 5) {
        loaders++;
        void load().finally(() => loaders--);
        if (nextFrame(set.count, Math.round(wanted()), direction, (n) => requested.has(n)) === undefined) break;
      }
    };

    /** Décode l'image la plus proche, puis ses voisines ; oublie les plus lointaines. */
    const decodeNear = () => {
      const here = toSet(Math.max(0, shown));
      const byDistance = [...blobs.keys()].sort((a, b) => Math.abs(a - here) - Math.abs(b - here));
      const keep = new Set(byDistance.slice(0, decodedMax));
      for (const [i, bitmap] of decoded) {
        if (!keep.has(i)) {
          bitmap.close();
          decoded.delete(i);
        }
      }
      for (const i of byDistance.slice(0, Math.min(10, decodedMax))) {
        if (decoded.has(i) || decoding.has(i) || decoding.size >= 4) continue;
        decoding.add(i);
        createImageBitmap(blobs.get(i)!)
          .then((bitmap) => {
            if (abort.signal.aborted) return bitmap.close();
            decoded.set(i, bitmap);
            schedule();
          })
          .catch(() => blobs.delete(i))
          .finally(() => {
            decoding.delete(i);
            if (!abort.signal.aborted) decodeNear();
          });
      }
    };

    /** Phrases et légendes : tout suit la même position que l'image. */
    const setText = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const gone = openingOut(shown);
      openingRef.current?.style.setProperty("opacity", String(1 - gone));
      openingRef.current?.style.setProperty("transform", `translateY(${-gone * 60}px)`);
      SCENES.forEach((sc, i) => {
        const box = captionRefs.current[i];
        if (!box) return;
        const { inn, out } = captionAt(i, shown);
        const on = inn > 0 && out < 1;
        box.style.visibility = on ? "visible" : "hidden";
        if (!on) return;
        box.style.opacity = String(1 - out);
        box.style.setProperty("--in", inn.toFixed(3));
        box.style.setProperty("--out", out.toFixed(3));
        if (!sc.parts || w < 1024) return;
        const r = frameRect(shown, w, h);
        const k = r.width / 2304;
        box.querySelectorAll<HTMLElement>("[data-part]").forEach((el, p) => {
          const { anchor, word } = sc.parts![p];
          el.style.top = `${r.y + anchor[1] * k}px`;
          el.style.left = `${r.x + Math.min(anchor[0], word) * k}px`;
          el.style.width = `${Math.abs(word - anchor[0]) * k}px`;
        });
      });
      setScene(sceneAt(shown));
      setOpened(gone < 0.6);
    };

    const paint = () => {
      const position = toSet(shown);
      let best = -1;
      for (const i of decoded.keys()) if (best < 0 || Math.abs(i - position) < Math.abs(best - position)) best = i;
      if (best < 0) return;
      const rested = shown === goal && sharp?.i === sharpFrame(position, set.count) ? sharp : undefined;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      // Cadrage calculé en pixels de page (il dépend de la taille de l'écran), puis agrandi.
      const box = frameRect(shown, canvas.clientWidth, canvas.clientHeight);
      const r = { x: box.x * dpr, y: box.y * dpr, width: box.width * dpr, height: box.height * dpr };
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(rested?.bitmap ?? decoded.get(best)!, r.x, r.y, r.width, r.height);
      // Chaque bord d'image visible à l'écran se fond dans la page.
      const fade = (x: number, y: number, fw: number, fh: number, x0: number, y0: number, x1: number, y1: number) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, BACKGROUND);
        g.addColorStop(1, CLEAR);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, fw, fh);
      };
      const right = r.x + r.width;
      const bottom = r.y + r.height;
      const fx = r.width * 0.12;
      const fy = r.height * 0.16;
      if (r.x > 0) fade(r.x - 1, 0, fx, h, r.x, 0, r.x + fx, 0);
      if (right < w) fade(right - fx, 0, fx + 2, h, right, 0, right - fx, 0);
      if (r.y > 0) fade(0, r.y - 1, w, fy, 0, r.y, 0, r.y + fy);
      if (bottom < h) fade(0, bottom - fy, w, fy + 2, 0, bottom, 0, bottom - fy);
      canvas.dataset.ready = "";
    };

    const draw = (now: number) => {
      raf = 0;
      const dt = Math.min(64, now - before || 16);
      before = now;
      if (shown < 0) shown = goal;
      const gap = goal - shown;
      shown = Math.abs(gap) < 0.002 ? goal : shown + gap * (1 - Math.exp(-dt / 120));
      if (shown !== goal) schedule();
      // La position avance encore après le dernier défilement : les images à décoder aussi.
      const here = Math.round(toSet(shown));
      if (here !== decodedAt) {
        decodedAt = here;
        decodeNear();
      }
      setText();
      paint();
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const onScroll = () => {
      const rect = section.getBoundingClientRect();
      const span = rect.height - canvas.clientHeight;
      const next = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) * LENGTH : 0;
      if (next !== goal) direction = next > goal ? 1 : -1;
      goal = next;
      fill();
      decodeNear();
      if (!raf) before = performance.now();
      schedule();
      sharpAbort?.abort();
      window.clearTimeout(restTimer);
      restTimer = window.setTimeout(sharpen, 280);
    };
    const onReady = () => {
      ready = true;
      fill();
      restTimer = window.setTimeout(sharpen, 1200);
    };

    onScroll();
    if (!ready) window.addEventListener("load", onReady, { once: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      abort.abort();
      window.removeEventListener("load", onReady);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
      sharpAbort?.abort();
      window.clearTimeout(restTimer);
      sharp?.bitmap.close();
      decoded.forEach((bitmap) => bitmap.close());
    };
  }, [mode, full, light, sharpSet]);

  const scrub = mode === "scrub";
  const opening = !scrub || opened || formFocused;
  return (
    <section
      id="film"
      ref={sectionRef}
      aria-label={stages[stages.length - 1]?.title}
      style={scrub ? { height: `${Math.round((LENGTH + 1) * 100)}svh` } : undefined}
      className="relative -mt-[69px] bg-slate-deep text-white"
    >
      <div className={`${scrub ? "sticky top-0" : "relative"} h-[100svh] overflow-hidden ${scrub ? "" : "min-h-[600px]"}`}>
        {/* Image d'ouverture : rendue par le serveur, cadrée comme la première image du canvas (OPENING). */}
        <picture>
          <source media={DESKTOP} srcSet={file(full, 0)} />
          <img
            src={file(light, 0)}
            alt=""
            aria-hidden="true"
            fetchPriority="high"
            className="absolute left-1/2 top-[86%] aspect-[2304/1080] w-[200.35%] max-w-none -translate-x-[58.33%] -translate-y-1/2 landscape:left-[70%] landscape:top-0 landscape:h-full landscape:w-auto landscape:translate-y-0"
          />
        </picture>
        {scrub && <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />}

        <div
          ref={openingRef}
          inert={!opening}
          onFocus={() => setFormFocused(true)}
          onBlur={() => setFormFocused(false)}
          className="lisere scene-ouverture absolute inset-x-0 top-[96px] px-5 sm:px-8 landscape:lg:top-1/2 landscape:lg:left-[5vw] landscape:lg:max-w-[46vw] landscape:lg:-translate-y-1/2 landscape:lg:px-0"
        >
          {children}
        </div>

        {scrub &&
          stages.map((stage, i) => {
            const { place, parts } = SCENES[i];
            const end = place === "final";
            return (
              // Visuel seulement : la liste des scènes, plus bas, porte le texte pour les lecteurs d'écran.
              <div
                key={stage.title}
                ref={(el) => {
                  captionRefs.current[i] = el;
                }}
                className="scene pointer-events-none invisible absolute inset-0"
              >
                <div className={`absolute inset-0 bg-[linear-gradient(180deg,rgba(16,47,32,.94)_18%,rgba(16,47,32,.7)_34%,rgba(16,47,32,0)_52%)] ${VEIL[place] || "lg:bg-none"}`} />
                <div className={`lisere scene-texte absolute inset-x-5 top-[92px] sm:inset-x-8 ${PLACE[place]}`}>
                  <p aria-hidden="true" className="lp-scene scene-mots"><Words text={stage.title} /></p>
                  <p aria-hidden="true" className={`scene-suite lp-lead mt-4 max-w-[34ch] text-white lg:mt-5 ${place === "haut" || end ? "lg:mx-auto lg:max-w-[52ch]" : ""}`}>{stage.text}</p>
                  {end && (
                    <div inert={scene !== i} className="scene-suite pointer-events-auto mt-6 flex flex-wrap gap-3 lg:justify-center">
                      {finale}
                    </div>
                  )}
                </div>
                {parts && stage.parts?.map((name, p) => {
                  const toRight = parts[p].word > parts[p].anchor[0];
                  return (
                    <div key={name} data-part aria-hidden="true" style={{ "--p": p } as CSSProperties} className={`piece absolute hidden h-0 lg:block ${toRight ? "" : "piece-gauche"}`}>
                      <span className="piece-trait" />
                      <span className="piece-mot lisere">{name}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}

        {scrub && (
          <>
            <p className={`pointer-events-none absolute bottom-6 left-1/2 hidden -translate-x-1/2 text-sm font-medium text-white/90 transition-opacity duration-500 lg:block ${opened ? "opacity-100" : "opacity-0"}`}>{labels.scroll}</p>
            <a
              href={`#${afterId}`}
              className={`absolute bottom-3 left-3 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-white/90 underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-[#D5F43B] lg:left-[calc(5vw-0.75rem)] ${scene === SCENES.length - 1 ? "invisible" : ""}`}
            >
              {labels.skip}
            </a>
          </>
        )}
      </div>

      {/* Les scènes en texte : visibles sans mouvement, réservées aux lecteurs d'écran quand le défilement les joue. */}
      <ol
        aria-label={labels.steps}
        className={scrub ? "sr-only" : "mx-auto grid max-w-6xl gap-x-8 gap-y-6 px-5 pb-14 pt-6 sm:grid-cols-2 sm:px-8 lg:grid-cols-3"}
      >
        {stages.map((stage) => (
          <li key={stage.title}>
            <span className="block text-lg font-semibold">{stage.title}</span>
            <span className="mt-1 block text-[15px] leading-6 text-white/90">{stage.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
