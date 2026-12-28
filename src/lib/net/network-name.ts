/**
 * Nom du routeur → noms du réseau. Règles fixes, sans IA : la même saisie donne
 * toujours les mêmes noms.
 */

const TECHNICAL = new Set(["HOTSPOT", "HSPT", "HS", "WIFI"]);
/** Noms d'usine : ils ne disent rien du commerce. */
const GENERIC = new Set(["MIKROTIK", "ROUTER", "ROUTEUR", "ROUTEROS"]);
/** Limite du SSID (802.11). Le nom est en ASCII : un caractère = un octet. */
export const SSID_MAX = 32;

/** « HSPT-ALDJOUMA » → « ALDJOUMA » ; "" si rien de propre au commerce. */
export function mainName(raw: string): string {
  const words = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\bWI[\s_-]?FI\b/g, "WIFI")
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  // Aux extrémités seulement : au milieu, le mot fait partie du nom.
  while (words.length > 0 && TECHNICAL.has(words[0])) words.shift();
  while (words.length > 0 && TECHNICAL.has(words[words.length - 1])) words.pop();
  if (words.every((w) => GENERIC.has(w))) return "";
  // « WIFI » et son espace doivent tenir : on retire des mots entiers.
  const room = SSID_MAX - " WIFI".length;
  while (words.length > 1 && words.join(" ").length > room) words.pop();
  return words.join(" ").slice(0, room);
}

export type NetworkNames = {
  main: string;
  ssid: string;
  hotspot: string;
  /** Autres écritures du Wi-Fi, proposées à côté. */
  variants: string[];
};

export function networkNames(raw: string): NetworkNames | null {
  const main = mainName(raw);
  if (!main) return null;
  const dashed = main.replace(/ /g, "-");
  return {
    main,
    ssid: `${main} WIFI`,
    hotspot: `${dashed}-WIFI`,
    variants: [`${main} WIFI`, `${dashed}-WIFI`, `WIFI ${main}`, `WIFI-${dashed}`],
  };
}
