/**
 * Reconnaître un téléphone sur le Wi-Fi. PUR : se teste sans base ni MikroTik.
 *
 * Relevé sur quatre zones le 28/12/2026 (1 672 baux) : 8 adresses MAC sur 10 sont
 * aléatoires, 6 appareils sur 10 donnent un nom, et ce nom est presque toujours le
 * MODÈLE, partagé par plusieurs clients. Un modèle identique est donc un indice
 * pour le responsable ; seul un nom propre à l'appareil est une preuve.
 */
import { retourDuClient } from "./ticket-bloque";

type Ligne = Record<string, string | undefined>;

/** « android-1f3a… » (identifiant propre à l'appareil), « A12-de-Awa », « Awa-s-iPhone ». */
export const nomPropre = (nom: string | null | undefined): boolean =>
  /^android-[0-9a-f]{12,}$/i.test(nom ?? "") || /-de-\p{L}{2,}/iu.test(nom ?? "") || /\p{L}{2,}-s-(iphone|ipad|galaxy|[a-z]+\d)/iu.test(nom ?? "");

const MARQUES: [RegExp, string][] = [
  [/iphone|ipad/i, "Apple"],
  [/galaxy|samsung|^sm-|^[ams]\d{2}[se]?(-|$)/i, "Samsung"],
  [/tecno/i, "TECNO"],
  [/infinix/i, "Infinix"],
  [/itel/i, "itel"],
  [/redmi|xiaomi|poco/i, "Xiaomi"],
  [/huawei/i, "Huawei"],
  [/honor/i, "Honor"],
  [/oppo|^cph\d/i, "OPPO"],
  [/realme|^rmx\d/i, "realme"],
  [/vivo/i, "vivo"],
  [/nokia/i, "Nokia"],
  [/pixel/i, "Google"],
  [/moto/i, "Motorola"],
  [/^zte/i, "ZTE"],
];

export const marque = (nom: string | null | undefined): string | null => MARQUES.find(([re]) => re.test(nom ?? ""))?.[1] ?? null;

/** À l'écran : « TECNO POP 10 ». Un identifiant technique ne dit rien à personne. */
export function nomLisible(nom: string | null | undefined): string | null {
  if (!nom || /^(android-[0-9a-f]{6,}|localhost|unknown)$/i.test(nom)) return null;
  const lisible = nom.replace(/[-_]+/g, " ").replace(/[^\p{L}\p{N} .+]/gu, "").trim().slice(0, 40);
  const m = marque(nom);
  return lisible && m && !lisible.toLowerCase().includes(m.toLowerCase()) && !/iphone|ipad|galaxy|redmi|pixel/i.test(nom) ? `${m} ${lisible}` : lisible || null;
}

export type FicheAppareil = { code: string; mac: string; name: string | null; lastSeenAt: Date };

/**
 * Les tickets d'un même téléphone revenu avec une autre adresse, d'après son nom.
 * `sur` : nom propre à l'appareil, ancienne adresse partie, une des deux aléatoire.
 * Le reste (même modèle) ne fait qu'aider le responsable.
 */
export function memeAppareil(moi: { mac: string; name: string | null }, carnet: FicheAppareil[], hotes: Ligne[]): { sur: boolean; fiches: FicheAppareil[] } {
  if (!moi.name || !nomLisible(moi.name) && !nomPropre(moi.name)) return { sur: false, fiches: [] };
  const nom = moi.name.toLowerCase();
  const fiches = carnet
    .filter((f) => f.mac !== moi.mac && f.name?.toLowerCase() === nom)
    .filter((f) => retourDuClient(moi.mac, [f.mac], hotes.filter((h) => (h["mac-address"] ?? "").toUpperCase() === f.mac)))
    .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
  return { sur: nomPropre(moi.name), fiches };
}

const DEPART = /logged out: (.+)$/i;

/**
 * Pourquoi ce ticket s'est-il déconnecté ? `messages` : les lignes du journal du
 * hotspot qui parlent de lui, de la plus ancienne à la plus récente. Le journal ne
 * remonte qu'à quelques dizaines de minutes : sans trace, on ne devine pas.
 */
export function motifDeconnexion(messages: string[], borneAllumeeDepuisS: number | null): string {
  if (messages.filter((m) => /limiting addresses per mac/i.test(m)).length >= 3) {
    return "Votre téléphone utilise deux adresses en même temps, et la borne le coupe à chaque fois. Dans les réglages Wi-Fi, oubliez ce réseau, puis reconnectez-vous. Si une « adresse IP fixe » est réglée, remettez-la sur automatique.";
  }
  const dernier = messages.findLast((m) => DEPART.test(m) || /login failed: no more sessions/i.test(m)) ?? "";
  if (/no more sessions/i.test(dernier)) return "Un autre appareil utilise ce ticket en ce moment.";
  const motif = DEPART.exec(dernier)?.[1] ?? "";
  if (/keepalive|idle/i.test(motif)) return "Votre téléphone s'est éloigné de la borne ou s'est mis en veille.";
  if (/admin reset/i.test(motif)) return "La connexion a été coupée depuis la borne, par le responsable ou par un déblocage.";
  if (/user request/i.test(motif)) return "Vous vous êtes déconnecté depuis la page du portail.";
  if (/lost dhcp lease|host is removed/i.test(motif)) return "La borne a changé l'adresse de votre téléphone.";
  if (/session timeout|uptime limit|traffic limit|limit reached/i.test(motif)) return "Le ticket a atteint sa limite de temps ou de volume.";
  if (borneAllumeeDepuisS !== null && borneAllumeeDepuisS < 2 * 3600) {
    const min = Math.max(1, Math.round(borneAllumeeDepuisS / 60));
    return `La borne Wi-Fi a redémarré il y a ${min < 60 ? `${min} minute${min > 1 ? "s" : ""}` : "plus d'une heure"}, sans doute une coupure de courant.`;
  }
  return "";
}
