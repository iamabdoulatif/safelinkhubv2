/**
 * « Mon ticket est verrouillé » : le verdict, à partir de ce que dit le routeur.
 * PUR : aucune connexion ici, la décision se teste sans MikroTik. L'exécution
 * est dans debloquer-ticket.ts.
 *
 * Le propriétaire d'un ticket est le PREMIER téléphone qui l'a connecté. Lui
 * seul peut le faire détacher d'un autre, même si l'autre navigue en ce moment.
 * Exception : le client revenu avec une nouvelle adresse MAC, voir retourDuClient.
 */
import { isRandomizedMac } from "@/lib/mikrotik/router-audit-fixes";
import { isoToMikhmonComment } from "@/lib/mikrotik/ticket-expiry-format";
import { estUnTicket } from "./ticket-perdu";
import { parseExpiryComment, wallKey, type Wall } from "@/lib/vouchers/reconcile";

export { estUnTicket };

type Ligne = Record<string, string | undefined>;

export type Verdict =
  | { etat: "inconnu" | "termine" | "desactive" | "epuise" | "deja_connecte" | "valide" | "mot_de_passe" | "horloge" | "autre_zone" }
  /** « occupe » : l'autre téléphone navigue en ce moment ; « a_liberer » : il est parti. */
  | { etat: "a_liberer" | "occupe"; id: string; delierMac: boolean; sessions: string[] };

/** Un téléphone silencieux depuis ce délai est parti : sa session traîne. */
const SILENCE_S = 5 * 60;

export const secondes = (duree = "") => {
  const unite: Record<string, number> = { w: 604_800, d: 86_400, h: 3600, m: 60, s: 1 };
  return [...duree.matchAll(/(\d+)(w|d|h|m(?!s)|s)/g)].reduce((t, [, n, u]) => t + Number(n) * unite[u], 0);
};

/** Date RouterOS, ISO (7.10+) ou « aug/24/2026 », sur la même échelle. */
const mur = (texte: string): Wall | null => parseExpiryComment(isoToMikhmonComment(texte) ?? texte);
const instant = (texte: string) => {
  const m = mur(texte);
  return m ? wallKey(m) : null;
};

/**
 * Les écritures à essayer : le clavier du téléphone met une majuscule tout seul,
 * et RouterOS distingue « Ab12 » de « ab12 ». Le code tel quel passe en premier.
 */
export const ecritures = (code: string): string[] => [...new Set([code, code.toLowerCase(), code.toUpperCase()])];

/** Après une coupure de courant, un routeur sans pile peut repartir à une vieille date. */
export function horlogeFausse(horloge: Ligne | undefined, maintenant = new Date()): boolean {
  const m = mur(`${horloge?.date ?? ""} ${horloge?.time ?? ""}`);
  // Plus d'un jour d'écart : aucun fuseau horaire ne l'explique.
  return m !== null && Math.abs(Date.UTC(m.y, m.mon, m.d, m.h, m.mi, m.s) - maintenant.getTime()) > 86_400_000;
}

export function jugerTicket({
  user,
  sessions,
  horloge,
  mac,
  partage = 1,
}: {
  user: Ligne | undefined;
  sessions: Ligne[];
  /** /system/clock du routeur : l'échéance est écrite à SON heure. */
  horloge: Ligne | undefined;
  mac: string;
  /** Appareils permis en même temps par le forfait (shared-users) ; 0 = sans limite. */
  partage?: number;
}): Verdict {
  const id = user?.[".id"];
  if (!user || !id) return { etat: "inconnu" };
  if (user.disabled === "true") return { etat: "desactive" };

  const fin = instant(user.comment ?? "");
  const maintenant = instant(`${horloge?.date ?? ""} ${horloge?.time ?? ""}`);
  if (fin !== null && maintenant !== null && fin <= maintenant) return { etat: "termine" };

  const limiteTemps = secondes(user["limit-uptime"]);
  const limiteOctets = Number(user["limit-bytes-total"] ?? 0);
  const octets = Number(user["bytes-in"] ?? 0) + Number(user["bytes-out"] ?? 0);
  if ((limiteTemps > 0 && secondes(user.uptime) >= limiteTemps) || (limiteOctets > 0 && octets >= limiteOctets)) {
    return { etat: "epuise" };
  }

  const meme = (m: string | undefined) => mac !== "" && (m ?? "").toUpperCase() === mac;
  if (sessions.some((s) => meme(s["mac-address"]))) return { etat: "deja_connecte" };
  const placeLibre = partage === 0 || sessions.length < partage;
  const autres = placeLibre ? [] : sessions.filter((s) => s[".id"]);
  const occupe = autres.some((s) => secondes(s["idle-time"]) < SILENCE_S);

  const epingle = user["mac-address"] ?? "";
  const delierMac = epingle !== "" && epingle !== "00:00:00:00:00:00" && !meme(epingle);
  if (!delierMac && autres.length === 0) {
    // Ticket « identifiant + mot de passe » : le code seul est refusé.
    return { etat: user.password && user.password !== user.name ? "mot_de_passe" : "valide" };
  }
  return { etat: occupe ? "occupe" : "a_liberer", id, delierMac, sessions: autres.map((s) => s[".id"]!) };
}

/**
 * Le client est sorti de la zone, puis revenu avec une autre adresse MAC (l'« adresse
 * privée » des téléphones change seule) : le routeur le prend pour un inconnu. On le
 * croit s'il a le code, que l'ancienne adresse n'est plus sur le Wi-Fi, et qu'une des
 * adresses au moins est privée : deux adresses d'usine sont deux appareils.
 *
 * `hotes` : les lignes /ip/hotspot/host des anciennes adresses.
 */
export function retourDuClient(mac: string, anciennes: string[], hotes: Ligne[]): boolean {
  if (!mac || anciennes.length === 0) return false;
  if (hotes.some((h) => secondes(h["idle-time"]) < SILENCE_S)) return false;
  return [mac, ...anciennes].some(isRandomizedMac);
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Jusqu'à quand : la date n'est écrite sur le ticket qu'à sa première connexion. */
function echeance(commentaire: string): string {
  const m = mur(commentaire);
  if (m) return ` Il finit le ${m.d === 1 ? "1er" : m.d} ${MOIS[m.mon]} à ${m.h} h ${String(m.mi).padStart(2, "0")}.`;
  return /^(vc|up)/i.test(commentaire) ? " Il n'a pas encore servi : sa durée commence à la première connexion." : "";
}

/** « Mon ticket est-il valable ? » Un oui ou un non d'abord, la raison ensuite. */
export function phraseValable(etat: Verdict["etat"] | "injoignable", commentaire = ""): { valable: boolean | null; texte: string } {
  const oui = (suite = "") => ({ valable: true, texte: `Oui, ce ticket est valable.${echeance(commentaire)}${suite}` });
  const non = (raison: string) => ({ valable: false, texte: `Non, ce ticket n'est pas valable. ${raison}` });
  switch (etat) {
    case "valide": return oui();
    case "deja_connecte": return oui(" Il est connecté sur cet appareil.");
    case "occupe": return oui(" Mais un autre appareil l'utilise en ce moment. Si votre téléphone est le premier à l'avoir connecté, touchez « Mon ticket est bloqué » et je déconnecte l'autre.");
    case "a_liberer": return oui(" Mais il est resté attaché à un autre téléphone, ou à l'ancienne adresse du vôtre. Touchez « Mon ticket est bloqué » et je regarde si je peux le libérer.");
    case "mot_de_passe": return oui(" Il a un mot de passe en plus du code : les deux sont écrits sur le ticket.");
    case "horloge": return { valable: null, texte: PHRASES_TICKET.horloge };
    case "autre_zone": return non("Il a été créé pour une autre zone Wi-Fi.");
    case "termine": return non("Sa durée est finie. Il faut un nouveau forfait.");
    case "epuise": return non("Tout ce qu'il permettait a été consommé. Il faut un nouveau forfait.");
    case "desactive": return non("Le responsable du Wi-Fi l'a désactivé.");
    case "inconnu": return non("Ce code n'existe pas ou plus sur ce Wi-Fi. Vérifiez chaque lettre.");
    case "injoignable": return { valable: null, texte: PHRASES_TICKET.injoignable };
  }
}

const SEP = "-|-";

export type Connexion = { code: string; mac: string; quand: Date };

/**
 * Qui a connecté quel ticket, et quand, d'après le journal des ventes MikHmon :
 * `date-|-heure-|-code-|-prix-|-ip-|-mac-|-…`. Il s'écrit à la première connexion
 * de tout ticket, papier compris.
 *
 * Il grossit à chaque vente : sur une grosse zone le routeur met plus de 14 s à le
 * lire (31/12/2026 : Noura échouait à chaque essai sur cinq zones). Il se lit donc
 * EN ARRIÈRE-PLAN, avec le relevé des ventes, et va dans le carnet des appareils :
 * jamais pendant qu'un client attend.
 */
export function connexionsDuJournal(journal: (string | undefined)[], maintenant: Date, jours: number): Connexion[] {
  const premieres = new Map<string, Connexion>();
  for (const nom of journal) {
    const c = (nom ?? "").split(SEP);
    const mac = (c[5] ?? "").toUpperCase();
    const m = mur(`${c[0]} ${c[1]}`);
    if (!m || !estUnTicket(c[2]) || !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) continue;
    // ponytail: heure du routeur prise pour de l'UTC ; vrai en Côte d'Ivoire, au Mali, au Sénégal et au Burkina.
    const quand = new Date(Date.UTC(m.y, m.mon, m.d, m.h, m.mi, m.s));
    const age = maintenant.getTime() - quand.getTime();
    // Une borne déréglée date ses ventes de 1970 ou de demain.
    if (age > jours * 86_400_000 || age < -86_400_000) continue;
    const cle = `${c[2]} ${mac}`;
    const deja = premieres.get(cle);
    if (!deja || quand < deja.quand) premieres.set(cle, { code: c[2], mac, quand });
  }
  return [...premieres.values()];
}

export type TicketPossible = {
  code: string;
  forfait: string;
  depuis: string;
  /** Téléphone qui l'utilisait, et s'il porte le même nom que celui qui demande. */
  appareil?: string | null;
  memeModele?: boolean;
};

/** Tickets encore bons, déjà utilisés, dont le téléphone a quitté le Wi-Fi. Le plus récent d'abord. */
export function ticketsOrphelins({ connexions, users, actifs, hotes, horloge }: { connexions: Connexion[]; users: Ligne[]; actifs: Ligne[]; hotes: Ligne[]; horloge: Ligne | undefined }): TicketPossible[] {
  const connectes = new Set(actifs.map((a) => a.user));
  const presents = new Set(hotes.map((h) => (h["mac-address"] ?? "").toUpperCase()));
  const parNom = new Map(users.map((u) => [u.name, u]));
  const tickets = new Map<string, { depuis: Date; present: boolean }>();
  for (const c of connexions) {
    const t = tickets.get(c.code);
    tickets.set(c.code, { depuis: t && t.depuis < c.quand ? t.depuis : c.quand, present: presents.has(c.mac) || !!t?.present });
  }
  const p2 = (n: number) => String(n).padStart(2, "0");
  return [...tickets]
    .filter(([code, t]) => !t.present && !connectes.has(code) && ["valide", "a_liberer"].includes(jugerTicket({ user: parNom.get(code), sessions: [], horloge, mac: "" }).etat))
    .sort((a, b) => b[1].depuis.getTime() - a[1].depuis.getTime())
    .slice(0, 40)
    .map(([code, { depuis: d }]) => ({
      code,
      forfait: parNom.get(code)?.profile ?? "",
      depuis: `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`,
    }));
}

/** Refus que seul le responsable peut lever : on propose de lui envoyer une demande. */
export const POUR_LE_RESPONSABLE: readonly string[] = ["pas_premier", "premier_inconnu", "trop", "desactive"];

export type EtatTicket = Exclude<Verdict["etat"], "a_liberer" | "occupe"> | "libere" | "libere_retour" | "injoignable" | "trop" | "absent" | "pas_premier" | "premier_inconnu";

export const PHRASES_TICKET: Record<EtatTicket, string> = {
  libere: "C'est réglé : votre téléphone est bien le premier à avoir connecté ce ticket. J'ai déconnecté l'autre appareil. Connectez-vous maintenant avec le même code ; le temps déjà utilisé reste compté.",
  libere_retour:
    "C'est réglé. Votre téléphone est revenu avec une nouvelle adresse Wi-Fi, et le ticket était resté attaché à l'ancienne : je l'ai détaché. Reconnectez-vous avec le même code ; le temps déjà utilisé reste compté. Pour l'éviter, désactivez « Adresse privée » (ou « MAC aléatoire ») dans les réglages de ce Wi-Fi.",
  valide: "Ce ticket est bon et rien ne le bloque. Ressaisissez le code en respectant les majuscules et les minuscules.",
  deja_connecte: "Ce ticket est déjà connecté sur cet appareil. Ouvrez une page internet pour vérifier.",
  pas_premier:
    "Ce ticket a d'abord été connecté sur un autre téléphone : je ne peux le débloquer que depuis celui-là. Si c'est le même téléphone et que son adresse vient de changer, attendez cinq minutes et réessayez. Sinon, montrez-le au responsable du Wi-Fi.",
  premier_inconnu:
    "Je ne retrouve pas le premier téléphone qui a connecté ce ticket, donc je ne peux pas le débloquer moi-même. Si vous venez de revenir sur ce Wi-Fi, réessayez dans cinq minutes. Sinon, montrez-le au responsable du Wi-Fi.",
  absent: "Je ne reconnais pas ce téléphone sur ce Wi-Fi. Reconnectez-vous au Wi-Fi, rouvrez le portail, puis touchez mon visage.",
  termine: "Ce ticket est arrivé à la fin de sa durée. Il faut un nouveau forfait.",
  epuise: "Ce ticket a consommé tout ce qu'il permettait. Il faut un nouveau forfait.",
  desactive: "Ce ticket a été désactivé par le responsable du Wi-Fi. Lui seul peut le rétablir.",
  inconnu: "Je ne trouve pas ce code sur ce Wi-Fi. Vérifiez chaque lettre. S'il est bien écrit, le ticket est terminé, ou il vient d'un autre réseau.",
  mot_de_passe: "Ce ticket est bon, mais il a un mot de passe en plus du code. Les deux sont écrits sur le ticket : saisissez-les dans les deux cases du portail.",
  horloge: "La borne Wi-Fi n'est plus à l'heure, sans doute après une coupure de courant : elle peut refuser des tickets encore bons. Votre ticket n'est pas perdu. Prévenez le responsable du Wi-Fi, puis réessayez.",
  autre_zone: "Ce ticket est fait pour une autre zone Wi-Fi. Il ne marche pas ici.",
  injoignable: "Je n'arrive pas à interroger la borne Wi-Fi pour le moment. Réessayez dans quelques minutes.",
  trop: "Ce ticket a déjà été débloqué deux fois aujourd'hui, c'est la limite. Gardez votre code pour vous, et voyez le responsable du Wi-Fi.",
};
