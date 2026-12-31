/**
 * Chronologie du film « Du premier port au dernier village ».
 *
 * Les seuils sont ceux du montage (production/sources/film.py) : si le film
 * change de découpage, c'est ici qu'on l'aligne. Fonctions pures, testées par
 * film-timeline.test.ts.
 */

/**
 * Le démontage dure deux fois plus longtemps que le reste : entre les images 86
 * et 354 du montage, le film compte une image intercalée de plus à chaque pas.
 * D'où deux échelles : le « film » (défilement, vidéo) et le « montage » (film.py),
 * sur laquelle tous les seuils de ce fichier sont écrits.
 */
const LAST = 719;
const SLOW = { from: 86, count: 269 };
const FILM_LAST = LAST + SLOW.count;

/** Avancement du film (défilement ou vidéo) → avancement du montage. */
export function toMontage(film: number): number {
  const n = film * FILM_LAST;
  return (n - Math.min(SLOW.count, Math.max(0, (n - SLOW.from) / 2))) / LAST;
}

/** L'inverse : où se trouve dans le film un instant du montage. */
export function toFilm(montage: number): number {
  const f = montage * LAST;
  return (f + Math.min(SLOW.count, Math.max(0, f - SLOW.from))) / FILM_LAST;
}

/** Avancement du montage (0 à 1) où commence chaque légende : équipements, baie, bureaux, villages. */
export const STAGE_STARTS = [0.12, 0.44, 0.68, 0.81] as const;

/** -1 pendant l'ouverture, puis l'index de la légende. Avancement du montage. */
export function stageAt(progress: number): number {
  let stage = -1;
  STAGE_STARTS.forEach((start, i) => {
    if (progress >= start) stage = i;
  });
  return stage;
}

/** Poses à charger en premier : le film reste lisible, même en défilant d'un trait. */
const KEY_POSES = [0, 0.06, 0.15, 0.175, 0.2, 0.25, 0.283, 0.306, 0.33, 0.36, 0.4, 0.43, 0.46, 0.5, 0.55, 0.6, 0.655, 0.69, 0.72, 0.775, 0.82, 0.86, 0.893, 0.92, 1];

export function keyFrames(frameCount: number): number[] {
  return [...new Set(KEY_POSES.map((p) => Math.round(toFilm(p) * (frameCount - 1))))];
}

/**
 * Prochaine image à télécharger : les poses clés, puis les voisines, d'abord
 * dans le sens du défilement. `undefined` quand il n'y a plus rien d'utile :
 * un visiteur qui ne descend pas ne télécharge pas le film entier.
 */
export function nextFrame(
  frameCount: number,
  current: number,
  direction: 1 | -1,
  requested: (i: number) => boolean,
  ahead = 36,
  behind = 10,
): number | undefined {
  const near = (from: number, to: number) => {
    for (let d = from; d <= to; d++) {
      const i = current + direction * d;
      if (i >= 0 && i < frameCount && !requested(i)) return i;
      const back = current - direction * d;
      if (d <= behind && back >= 0 && back < frameCount && !requested(back)) return back;
    }
    return undefined;
  };
  return near(0, 4) ?? keyFrames(frameCount).find((i) => !requested(i)) ?? near(5, ahead);
}

/** Le rendu fait 2304 × 1080, sujet à 58,3 % de la largeur : il y a de quoi recadrer sans rien couper. */
const SOURCE = { width: 2304, height: 1080, subject: 1344 };
/** En dessous de cette largeur visible, la baie ou les villages sortiraient du cadre. */
const MIN_VISIBLE = 1700;
/** Place idéale du sujet à l'écran (0 = bord gauche) : à droite du texte, puis recentré pour les plans larges. */
const FOCUS: Keys = [[0, 0.669], [0.436, 0.669], [0.455, 0.57], [0.69, 0.57], [0.705, 0.5], [0.8, 0.5], [0.82, 0.55], [0.9, 0.55], [0.94, 0.47], [1, 0.47]];
/** Bord droit à garder dans le cadre : pointe d'antenne, porte de la baie, dernier village. Passe avant FOCUS. */
const RIGHT_EDGE: Keys = [[0, 1910], [0.12, 1930], [0.14, 2095], [0.17, 2095], [0.19, 1960], [0.436, 1960], [0.455, 2190], [0.69, 2190], [0.705, 2304], [0.8, 2304], [0.82, 1960], [0.9, 1960], [0.94, 2265], [1, 2265]];

type Keys = ReadonlyArray<readonly [number, number]>;
function at(keys: Keys, progress: number): number {
  const next = keys.findIndex(([p]) => p >= progress);
  if (next <= 0) return keys[next === 0 ? 0 : keys.length - 1][1];
  const [p0, v0] = keys[next - 1];
  const [p1, v1] = keys[next];
  const t = (progress - p0) / (p1 - p0);
  return v0 + (v1 - v0) * t * t * (3 - 2 * t);
}

/** Une image sur deux existe en 4K : celle à montrer quand le défilement s'arrête. */
export function sharpFrame(current: number, frameCount: number): number {
  return Math.min(Math.floor((frameCount - 1) / 2) * 2, Math.round(current / 2) * 2);
}

/** Où dessiner l'image dans un cadre donné, à un avancement du montage. L'image n'est jamais rognée en hauteur. */
export function frameRect(progress: number, width: number, height: number) {
  const visible = Math.max(MIN_VISIBLE, (width / height) * SOURCE.height);
  const scale = width / visible;
  const left =
    visible >= SOURCE.width
      ? SOURCE.width - visible // plus large que l'image : collée à droite, fondue à gauche sous le texte
      : Math.min(SOURCE.width - visible, Math.max(0, SOURCE.subject - at(FOCUS, progress) * visible, at(RIGHT_EDGE, progress) - visible));
  const h = SOURCE.height * scale;
  return { x: -left * scale, y: (height - h) / 2, width: SOURCE.width * scale, height: h };
}
