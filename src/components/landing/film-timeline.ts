/**
 * Mise en scène du film « Du premier port au dernier village ».
 *
 * Le défilement ne suit pas le film au même rythme partout : il s'arrête sur
 * chaque scène, le temps de lire, puis accélère jusqu'à la suivante. Tout ce qui
 * bouge à l'écran (image, cadrage, phrases, légendes) se calcule à partir d'UNE
 * position, en hauteurs d'écran : remonter rejoue donc tout à l'envers.
 *
 * Les images sont numérotées de 0 à 329 (fichiers 001 à 330). Si le film change
 * de découpage (production/sources/film.py), c'est ici qu'on l'aligne.
 * Fonctions pures, testées par film-timeline.test.ts.
 */

export const FRAME_COUNT = 330;
const LAST = FRAME_COUNT - 1;

/** Un point du film, dans le repère du rendu (2304 × 1080). */
type Point = readonly [x: number, y: number];
/** `sx` : point du film à poser en `at` (part de la largeur) ; `min` : largeur du film à garder visible ; `z` : hauteur de l'image, en part de l'écran ; `cy` : son milieu. */
type Shot = { sx: number; at: number; min: number; z: number; cy?: number };
export type Place = "haut" | "gauche" | "droite" | "bas-gauche" | "haut-gauche" | "final";
type Scene = {
  /** Images montrées pendant l'arrêt. Égales quand des légendes pointent des pièces. */
  hold: readonly [number, number];
  /** Hauteurs d'écran pour arriver à la scène, puis pour la lire. */
  travel: number;
  stay: number;
  place: Place;
  wide: Shot;
  tall: Shot;
  /** Une légende par pièce : ce qu'elle désigne, et la position du mot. Même ordre que les textes. */
  parts?: readonly { anchor: Point; word: number }[];
};

const BENCH = 1344; // axe du socle où tournent les appareils
const tallDevice: Shot = { sx: BENCH + 60, at: 0.5, min: 1330, z: 1, cy: 0.64 };

export const OPENING = {
  stay: 0.25,
  wide: { sx: BENCH, at: 0.7, min: 1700, z: 1 } as Shot,
  tall: { sx: BENCH, at: 0.5, min: 1150, z: 1, cy: 0.86 } as Shot,
};

export const SCENES: readonly Scene[] = [
  {
    hold: [44, 44], travel: 1, stay: 0.8, place: "haut",
    wide: { sx: 1450, at: 0.5, min: 2050, z: 0.84 },
    tall: { ...tallDevice, sx: 1455 },
    parts: [
      { anchor: [930, 345], word: 690 },
      { anchor: [1000, 665], word: 690 },
      { anchor: [945, 790], word: 690 },
      { anchor: [2045, 300], word: 2140 },
      { anchor: [1410, 588], word: 2140 },
    ],
  },
  { hold: [91, 95], travel: 0.9, stay: 0.6, place: "droite", wide: { sx: BENCH, at: 0.31, min: 1700, z: 0.94 }, tall: tallDevice },
  { hold: [130, 134], travel: 0.9, stay: 0.6, place: "gauche", wide: { sx: BENCH, at: 0.68, min: 1700, z: 0.94 }, tall: tallDevice },
  { hold: [163, 167], travel: 0.8, stay: 0.6, place: "droite", wide: { sx: 1290, at: 0.31, min: 1700, z: 0.87 }, tall: { ...tallDevice, sx: 1280 } },
  {
    hold: [207, 207], travel: 1, stay: 0.8, place: "gauche",
    wide: { sx: 1500, at: 0.61, min: 1560, z: 1 },
    tall: { sx: 1330, at: 0.5, min: 980, z: 1, cy: 0.67 },
    parts: [
      { anchor: [1590, 240], word: 1790 },
      { anchor: [1700, 520], word: 1790 },
      { anchor: [1490, 720], word: 1790 },
      { anchor: [1640, 905], word: 1790 },
    ],
  },
  { hold: [243, 249], travel: 1.2, stay: 0.6, place: "haut-gauche", wide: { sx: 1500, at: 0.65, min: 1600, z: 1 }, tall: { sx: 1330, at: 0.5, min: 900, z: 1, cy: 0.67 } },
  { hold: [270, 276], travel: 0.8, stay: 0.6, place: "bas-gauche", wide: { sx: 1430, at: 0.56, min: 1700, z: 1 }, tall: { sx: 1400, at: 0.5, min: 1150, z: 1, cy: 0.68 } },
  { hold: [304, 307], travel: 1, stay: 0.6, place: "haut-gauche", wide: { sx: 1290, at: 0.62, min: 1500, z: 1 }, tall: { sx: 1290, at: 0.5, min: 860, z: 1, cy: 0.7 } },
  { hold: [322, 329], travel: 0.9, stay: 0.7, place: "final", wide: { sx: 1355, at: 0.5, min: 2304, z: 0.74 }, tall: { sx: 1355, at: 0.5, min: 1800, z: 1, cy: 0.77 } },
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Début et fin de l'arrêt de chaque scène, en hauteurs d'écran. */
export const STOPS: readonly (readonly [number, number])[] = (() => {
  let s = OPENING.stay;
  return SCENES.map((scene) => {
    const from = s + scene.travel;
    s = from + scene.stay;
    return [from, s] as const;
  });
})();
/** Longueur du film, en hauteurs d'écran de défilement. */
export const LENGTH = STOPS[STOPS.length - 1][1];

const TABLE: readonly (readonly [number, number])[] = [
  [0, 0],
  [OPENING.stay, 2],
  ...SCENES.flatMap((scene, i) => [[STOPS[i][0], scene.hold[0]], [STOPS[i][1], scene.hold[1]]] as const),
];

/** Position (hauteurs d'écran) → image du film, avec fractions. */
export function frameAt(s: number): number {
  const next = TABLE.findIndex(([p]) => p >= s);
  if (next === 0) return 0;
  if (next < 0) return LAST;
  const [s0, f0] = TABLE[next - 1];
  const [s1, f1] = TABLE[next];
  const t = (s - s0) / (s1 - s0);
  return lerp(f0, f1, next % 2 ? t : smooth(t)); // arrêt : dérive lente ; trajet : départ et arrivée en douceur
}

/** Visibilité d'une scène : `inn` monte à l'arrivée, `out` au départ. La dernière reste. */
export function captionAt(i: number, s: number): { inn: number; out: number } {
  const [from, to] = STOPS[i];
  return {
    inn: clamp((s - (from - 0.28)) / 0.36),
    out: i === SCENES.length - 1 ? 0 : clamp((s - (to - 0.02)) / 0.24),
  };
}
/** Le bloc d'ouverture s'efface dès que le film part. */
export const openingOut = (s: number) => clamp((s - 0.12) / 0.4);
/** Scène à l'écran, ou -1. */
export const sceneAt = (s: number) => SCENES.findIndex((_, i) => captionAt(i, s).inn > 0.5 && captionAt(i, s).out < 0.5);

const SOURCE = { width: 2304, height: 1080 };

function place(shot: Shot, width: number, height: number) {
  const visible = Math.max(shot.min, ((width / height) * SOURCE.height) / shot.z);
  const scale = width / visible;
  const h = SOURCE.height * scale;
  return { x: shot.at * width - shot.sx * scale, y: (shot.cy ? shot.cy * height : height) - (shot.cy ? h / 2 : h), width: SOURCE.width * scale, height: h };
}

/** Où dessiner l'image, à une position donnée. En hauteur (téléphone), le sujet remplit la largeur sous le texte. */
export function frameRect(s: number, width: number, height: number) {
  const key = width > height ? "wide" : "tall";
  // Téléphone couché : le texte tient la moitié gauche, le sujet la droite.
  const shotOf = (scene: { wide: Shot; tall: Shot }): Shot =>
    key === "wide" && height < 520 ? { sx: scene.tall.sx, at: 0.74, min: scene.tall.min * 1.9, z: 1 } : scene[key];
  const stops = [{ from: 0, to: OPENING.stay, shot: OPENING[key] }, ...SCENES.map((scene, i) => ({ from: STOPS[i][0], to: STOPS[i][1], shot: shotOf(scene) }))];
  let i = stops.findIndex((stop) => s <= stop.to);
  if (i < 0) i = stops.length - 1;
  const here = place(stops[i].shot, width, height);
  if (s >= stops[i].from || i === 0) return here;
  const before = place(stops[i - 1].shot, width, height);
  const t = smooth((s - stops[i - 1].to) / (stops[i].from - stops[i - 1].to));
  return { x: lerp(before.x, here.x, t), y: lerp(before.y, here.y, t), width: lerp(before.width, here.width, t), height: lerp(before.height, here.height, t) };
}

/** Poses à charger en premier : les arrêts, puis de quoi suivre chaque trajet, même en défilant d'un trait. */
export function keyFrames(count: number): number[] {
  const poses = [0, ...SCENES.flatMap((s) => s.hold), 20, 36, 40, 54, 62, 70, 80, 87, 101, 112, 119, 125, 143, 155, 160, 176, 188, 197, 203, 218, 226, 234, 239, 260, 265, 283, 290, 297, 311, 316];
  return [...new Set(poses.map((f) => Math.round((f / LAST) * (count - 1))))];
}

/**
 * Prochaine image à télécharger : les voisines immédiates, les poses clés, puis
 * le sens du défilement. `undefined` quand il n'y a plus rien d'utile : un
 * visiteur qui ne descend pas ne télécharge pas le film entier.
 */
export function nextFrame(
  count: number,
  current: number,
  direction: 1 | -1,
  requested: (i: number) => boolean,
  ahead = 36,
  behind = 10,
): number | undefined {
  const near = (from: number, to: number) => {
    for (let d = from; d <= to; d++) {
      const i = current + direction * d;
      if (i >= 0 && i < count && !requested(i)) return i;
      const back = current - direction * d;
      if (d <= behind && back >= 0 && back < count && !requested(back)) return back;
    }
    return undefined;
  };
  return near(0, 4) ?? keyFrames(count).find((i) => !requested(i)) ?? near(5, ahead);
}

/** Une image sur deux existe en 4K : celle à montrer quand le défilement s'arrête. */
export function sharpFrame(current: number, count: number): number {
  return Math.min(Math.floor((count - 1) / 2) * 2, Math.round(current / 2) * 2);
}
