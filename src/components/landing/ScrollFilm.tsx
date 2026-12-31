"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import Words from "./Words";
import { frameRect, nextFrame, sharpFrame, STAGE_STARTS, stageAt, toFilm, toMontage } from "./film-timeline";

/**
 * Film du hero piloté par le scroll.
 *
 * ORDINATEUR (variante CSS `film:` = paysage ET pointeur précis) : la section
 * est « épinglée » sur plusieurs hauteurs d'écran ; chaque position de scroll
 * correspond à UNE image d'une séquence (WebP) dessinée sur un canvas. C'est la
 * seule technique qui reste image par image sur tous les navigateurs : piloter
 * `video.currentTime` au scroll saccade sur Safari/iOS. En remontant, on relit
 * les mêmes images à l'envers.
 *
 * TÉLÉPHONE ET TABLETTE, iPad en paysage compris : le texte PUIS le même film,
 * entier, en vidéo 16:9, avec ses quatre étapes à toucher. Rien n'est épinglé.
 *
 * MOUVEMENT RÉDUIT, ÉCONOMIE DE DONNÉES : l'affiche fixe et les étapes en texte.
 *
 * La séquence et la vidéo ne sont jamais téléchargées ensemble.
 */
export type FilmStage = { title: string; text: string };
export type FilmLabels = { scroll: string; skip: string; play: string; pause: string; steps: string };

type Mode = "poster" | "video" | "scrub";

/** Images décodées gardées en mémoire (≈ 7 Mo chacune) ; les autres restent compressées. */
const DECODED_MAX = 24;
/**
 * Dix images par seconde au plus. Cloudflare coupe une adresse IP au-delà de 300
 * requêtes en 10 s, et tout un Wi-Fi partage la même : le portail captif avec.
 */
const REQUEST_GAP = 100;
/** Vert forêt (--slate-deep) : le film est exporté sur ce même fond. */
const BACKGROUND = "#102F20";
/** Où poser la légende pour ne pas couvrir le sujet : la vue plongeante laisse le bas libre, la maquette le haut. */
const CAPTION_PLACE = ["top-1/2 -translate-y-1/2", "top-1/2 -translate-y-1/2", "bottom-24", "top-28"];

export default function ScrollFilm({
  frameCount,
  framePath,
  sharpPath,
  poster,
  videoMp4,
  videoWebm,
  videoMp4Small,
  videoWebmSmall,
  stages,
  labels,
  afterId,
  children,
}: {
  frameCount: number;
  /** Chemin des images, `{i}` remplacé par le numéro sur 3 chiffres (001…). */
  framePath: string;
  /** Mêmes numéros, en 3840 px : une image sur deux, montrée quand le défilement s'arrête. */
  sharpPath: string;
  /** Affiche 16:9 des écrans tactiles ; l'ordinateur prend la première image. */
  poster: string;
  videoMp4: string;
  videoWebm: string;
  /** Même film en 720p, servi aux téléphones. */
  videoMp4Small: string;
  videoWebmSmall: string;
  /** Légendes, dans l'ordre de STAGE_STARTS. */
  stages: FilmStage[];
  labels: FilmLabels;
  /** Ancre du contenu qui suit le film, pour « passer l'animation ». */
  afterId: string;
  /** Bloc d'ouverture : titre, texte, CTA (rendu côté serveur). */
  children: ReactNode;
}) {
  const [mode, setMode] = useState<Mode | null>(null); // null : rendu serveur, avant de connaître l'appareil
  const [stage, setStage] = useState(-1); // -1 = bloc d'ouverture
  const [formFocused, setFormFocused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pausedByUser = useRef(false);

  const src = useCallback((i: number) => framePath.replace("{i}", String(i + 1).padStart(3, "0")), [framePath]);

  // Choix du mode, APRÈS le montage : le serveur rend toujours l'affiche.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = window.matchMedia("(min-width: 1024px) and (orientation: landscape) and (pointer: fine)").matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    const nextMode: Mode = reduced || saveData ? "poster" : wide ? "scrub" : "video";

    if (nextMode !== "video") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dépend de l'appareil, inconnu au rendu serveur
      setMode(nextMode);
      return;
    }

    // La vidéo attend que la page soit chargée : sur un petit réseau, elle
    // prendrait la bande passante du texte, du menu et des polices. L'affiche,
    // rendue côté serveur, tient la place.
    let timer = 0;
    const activateVideo = () => {
      timer = window.setTimeout(() => setMode("video"), 200);
    };
    if (document.readyState === "complete") activateVideo();
    else window.addEventListener("load", activateVideo, { once: true });
    return () => {
      window.removeEventListener("load", activateVideo);
      window.clearTimeout(timer);
    };
  }, []);

  // ---------------------------------------------------------------- ordinateur
  useEffect(() => {
    if (mode !== "scrub") return;
    const canvas = canvasRef.current;
    const section = sectionRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !section || !ctx) return;

    const requested = new Set<number>();
    const blobs = new Map<number, Blob>();
    const decoded = new Map<number, ImageBitmap>();
    const decoding = new Set<number>();
    const abort = new AbortController();
    let wanted = 0; // position voulue par le défilement
    let shown = 0; // position affichée, qui la rejoint en douceur
    let direction: 1 | -1 = 1;
    let drawnKey = "";
    let raf = 0;
    let sharp: { i: number; bitmap: ImageBitmap } | undefined; // une seule en mémoire (≈ 27 Mo)
    let sharpAbort: AbortController | undefined;
    let restTimer = 0;

    /** À l'arrêt : la même image en 4K, si l'écran a de quoi la montrer et le réseau de quoi la porter. */
    const sharpen = async () => {
      const slow = /2g|3g/.test((navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "");
      const i = sharpFrame(wanted, frameCount);
      if (slow || !ready || sharp?.i === i || frameRect(0, canvas.width, canvas.height).width < 2100) return;
      sharpAbort = new AbortController();
      try {
        const res = await fetch(sharpPath.replace("{i}", String(i + 1).padStart(3, "0")), { signal: sharpAbort.signal });
        if (!res.ok) return;
        const bitmap = await createImageBitmap(await res.blob());
        if (abort.signal.aborted || sharpFrame(wanted, frameCount) !== i) return bitmap.close();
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
      const i = nextFrame(frameCount, Math.round(wanted), direction, (n) => requested.has(n));
      if (i === undefined || abort.signal.aborted) return;
      requested.add(i);
      try {
        const res = await fetch(src(i), { signal: abort.signal });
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
      if (!ready && wanted === 0) return;
      while (loaders < 5) {
        loaders++;
        void load().finally(() => loaders--);
        if (nextFrame(frameCount, Math.round(wanted), direction, (n) => requested.has(n)) === undefined) break;
      }
    };

    /** Décode l'image la plus proche, puis ses voisines ; oublie les plus lointaines. */
    const decodeNear = () => {
      const byDistance = [...blobs.keys()].sort((a, b) => Math.abs(a - shown) - Math.abs(b - shown));
      const keep = new Set(byDistance.slice(0, DECODED_MAX));
      for (const [i, bitmap] of decoded) {
        if (!keep.has(i)) {
          bitmap.close();
          decoded.delete(i);
        }
      }
      for (const i of byDistance.slice(0, 10)) {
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

    const draw = () => {
      raf = 0;
      const gap = wanted - shown;
      shown = Math.abs(gap) < 0.4 ? wanted : shown + gap * 0.24;
      if (shown !== wanted) schedule();

      let best = -1;
      for (const i of decoded.keys()) if (best < 0 || Math.abs(i - shown) < Math.abs(best - shown)) best = i;
      if (best < 0) return;
      const rested = shown === wanted && sharp?.i === sharpFrame(wanted, frameCount) ? sharp : undefined;
      if (rested) best = rested.i;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      const key = `${best}/${w}/${h}/${rested ? "4k" : ""}`;
      if (key === drawnKey || !w || !h) return;
      drawnKey = key;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const r = frameRect(toMontage(best / (frameCount - 1)), w, h);
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(rested?.bitmap ?? decoded.get(best)!, r.x, r.y, r.width, r.height);
      // Écran plus haut ou plus large que l'image : ses bords se fondent dans la page.
      const fade = (x0: number, y0: number, x1: number, y1: number) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, BACKGROUND);
        g.addColorStop(1, "rgba(16,47,32,0)");
        ctx.fillStyle = g;
        ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) || w, Math.abs(y1 - y0) || h);
      };
      if (r.y > 1) {
        fade(0, r.y - 1, 0, r.y + r.height * 0.16);
        fade(0, r.y + r.height + 1, 0, r.y + r.height * 0.84);
      }
      if (r.x > 1) fade(r.x - 1, 0, r.x + r.width * 0.2, 0);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const onScroll = () => {
      const rect = section.getBoundingClientRect();
      const span = section.offsetHeight - window.innerHeight;
      const progress = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 0;
      const next = progress * (frameCount - 1);
      if (next !== wanted) direction = next > wanted ? 1 : -1;
      wanted = next;
      setStage(stageAt(toMontage(progress)));
      fill();
      decodeNear();
      schedule();
      sharpAbort?.abort();
      window.clearTimeout(restTimer);
      restTimer = window.setTimeout(sharpen, 280);
    };
    const onResize = () => {
      drawnKey = "";
      schedule();
    };

    const onReady = () => {
      ready = true;
      fill();
      restTimer = window.setTimeout(sharpen, 1200);
    };

    onScroll();
    if (!ready) window.addEventListener("load", onReady, { once: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      abort.abort();
      window.removeEventListener("load", onReady);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      if (raf) cancelAnimationFrame(raf);
      sharpAbort?.abort();
      window.clearTimeout(restTimer);
      sharp?.bitmap.close();
      decoded.forEach((bitmap) => bitmap.close());
    };
  }, [mode, frameCount, src, sharpPath]);

  // --------------------------------------------------------- téléphone, tablette
  const play = useCallback(() => {
    // Lecture refusée (économie d'énergie iOS…) : le bouton « Lire » reste affiché.
    videoRef.current?.play().catch(() => setPlaying(false));
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (mode !== "video" || !video) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) video.pause();
        else if (!pausedByUser.current) play();
      },
      { threshold: 0.25 },
    );
    seen.observe(video);
    return () => seen.disconnect();
  }, [mode, play]);

  const toggle = () => {
    pausedByUser.current = playing;
    if (playing) videoRef.current?.pause();
    else play();
  };
  const goTo = (i: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return play();
    // Un peu après le raccord, pour tomber sur une image parlante.
    video.currentTime = video.duration * toFilm(STAGE_STARTS[i] + 0.012);
    pausedByUser.current = false;
    play();
  };

  const scrub = mode === "scrub";
  const opening = !scrub || stage === -1 || formFocused;
  const media = "absolute inset-0 h-full w-full object-cover";
  return (
    <section
      ref={sectionRef}
      aria-label={stages[stages.length - 1]?.title}
      className={`relative bg-slate-deep text-white ${scrub ? "h-[1400vh]" : ""}`}
    >
      <div
        className={`${scrub ? "sticky top-0" : "relative"} flex flex-col overflow-hidden film:block film:h-[100svh] film:min-h-[560px]`}
      >
        {/* Média : affiche (serveur, mouvement réduit), vidéo (tactile) ou canvas
            (ordinateur). Sous le texte au doigt, plein cadre à la souris, sous la
            barre de navigation (61 px) qui couvrirait sinon les antennes. */}
        <div className="relative order-2 aspect-video w-full film:absolute film:inset-x-0 film:bottom-0 film:top-[61px] film:aspect-auto film:w-auto">
          <picture>
            <source media="(min-width: 1024px) and (orientation: landscape) and (pointer: fine)" srcSet={src(0)} />
            <img src={poster} alt="" aria-hidden="true" fetchPriority="high" className={`${media} film:object-[16%_50%]`} />
          </picture>
          {mode === "video" && (
            <>
              <video
                ref={videoRef}
                className={media}
                muted
                loop
                playsInline
                preload="metadata"
                poster={poster}
                aria-hidden="true"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={(e) => setStage(stageAt(toMontage(e.currentTarget.currentTime / (e.currentTarget.duration || 1))))}
              >
                {/* 720p sur téléphone : le cadre y fait moins de 800 px de large. */}
                <source src={videoWebmSmall} type="video/webm" media="(max-width: 767px)" />
                <source src={videoMp4Small} type="video/mp4" media="(max-width: 767px)" />
                <source src={videoWebm} type="video/webm" />
                <source src={videoMp4} type="video/mp4" />
              </video>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? labels.pause : labels.play}
                className="absolute bottom-3 left-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-slate-deep/80 text-white transition-colors hover:text-[#D5F43B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D5F43B]"
              >
                {playing ? <Pause aria-hidden="true" className="h-4 w-4" /> : <Play aria-hidden="true" className="h-4 w-4" />}
              </button>
            </>
          )}
          {scrub && <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />}
          {/* Empilé : le film se fond dans la page en haut et en bas. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -inset-y-px bg-[linear-gradient(180deg,#102F20_0%,rgba(16,47,32,0)_9%,rgba(16,47,32,0)_91%,#102F20_100%)] film:hidden"
          />
        </div>

        {/* Voile de lisibilité côté texte ; il s'allège quand le sujet se recentre. */}
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 hidden w-full bg-[linear-gradient(90deg,rgba(16,47,32,.94)_0%,rgba(16,47,32,.78)_28%,rgba(16,47,32,0)_58%)] transition-opacity duration-700 film:block ${stage === 3 ? "opacity-75" : "opacity-100"}`}
        />

        <div className="relative order-1 mx-auto w-full max-w-6xl px-5 pb-8 pt-12 sm:px-8 sm:pt-16 film:flex film:h-full film:items-center film:py-0">
          <div className="max-w-xl film:max-w-[min(36rem,42vw)]">
            <div
              inert={!opening}
              onFocus={() => setFormFocused(true)}
              onBlur={() => setFormFocused(false)}
              className={`lisere transition-[opacity,translate] duration-500 ${opening ? "opacity-100" : "-translate-y-3 opacity-0"}`}
            >
              {children}
            </div>
            {scrub &&
              stages.map((s, i) => {
                const on = stage === i && !opening;
                return (
                  // Visuel seulement : la liste des étapes, plus bas, porte le texte pour les lecteurs d'écran.
                  <div
                    key={s.title}
                    aria-hidden="true"
                    data-on={on}
                    className={`lisere mots pointer-events-none absolute max-w-[min(25rem,29vw)] transition-opacity duration-500 ${CAPTION_PLACE[i]} ${on ? "opacity-100" : "opacity-0"}`}
                  >
                    <p className="lp-h2"><Words text={s.title} /></p>
                    <p className="suite lp-lead mt-4 max-w-sm text-white">{s.text}</p>
                  </div>
                );
              })}
          </div>
        </div>

        {scrub && (
          <>
            {stage === -1 && (
              <p className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 text-sm font-medium text-white/90">{labels.scroll}</p>
            )}
            <a
              href={`#${afterId}`}
              className="absolute bottom-3 right-6 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-white/90 underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-[#D5F43B]"
            >
              {labels.skip}
            </a>
          </>
        )}

        {/* Les quatre étapes : à toucher sous la vidéo, en texte simple sans mouvement,
            et réservées aux lecteurs d'écran quand le défilement les affiche déjà. */}
        <ol
          aria-label={labels.steps}
          className={`relative order-3 mx-auto grid w-full max-w-6xl gap-1 px-3 pb-10 pt-2 sm:grid-cols-2 sm:px-6 ${
            scrub ? "sr-only" : mode === "poster" ? "film:absolute film:inset-x-0 film:bottom-0 film:grid-cols-4 film:pb-6" : "film:sr-only"
          }`}
        >
          {stages.map((s, i) => {
            const current = mode === "video" && stage === i;
            const body = (
              <>
                <span className={`block font-semibold transition-colors ${current ? "text-[#D5F43B]" : "text-white"}`}>{s.title}</span>
                <span className="mt-0.5 block text-[15px] leading-6 text-white/90">{s.text}</span>
              </>
            );
            return (
              <li key={s.title}>
                {mode === "video" ? (
                  <button
                    type="button"
                    onClick={() => goTo(i)}
                    aria-current={current ? "step" : undefined}
                    className={`h-full w-full rounded-xl px-3 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#D5F43B] ${current ? "bg-white/[.07]" : "active:bg-white/5"}`}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="px-3 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
