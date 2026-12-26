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
import { parseExpiryComment, wallKey, type Wall } from "@/lib/vouchers/reconcile";

type Ligne = Record<string, string | undefined>;

export type Verdict =
  | { etat: "inconnu" | "termine" | "desactive" | "epuise" | "deja_connecte" | "valide" }
  /** « occupe » : l'autre téléphone navigue en ce moment ; « a_liberer » : il est parti. */
  | { etat: "a_liberer" | "occupe"; id: string; delierMac: boolean; sessions: string[] };

/** Un téléphone silencieux depuis ce délai est parti : sa session traîne. */
const SILENCE_S = 5 * 60;

const secondes = (duree = "") => {
  const unite: Record<string, number> = { w: 604_800, d: 86_400, h: 3600, m: 60, s: 1 };
  return [...duree.matchAll(/(\d+)(w|d|h|m(?!s)|s)/g)].reduce((t, [, n, u]) => t + Number(n) * unite[u], 0);
};

/** Date RouterOS, ISO (7.10+) ou « aug/24/2026 », sur la même échelle. */
const mur = (texte: string): Wall | null => parseExpiryComment(isoToMikhmonComment(texte) ?? texte);
const instant = (texte: string) => {
  const m = mur(texte);
  return m ? wallKey(m) : null;
};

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
  if (!delierMac && autres.length === 0) return { etat: "valide" };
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
    case "termine": return non("Sa durée est finie. Il faut un nouveau forfait.");
    case "epuise": return non("Tout ce qu'il permettait a été consommé. Il faut un nouveau forfait.");
    case "desactive": return non("Le responsable du Wi-Fi l'a désactivé.");
    case "inconnu": return non("Ce code n'existe pas ou plus sur ce Wi-Fi. Vérifiez chaque lettre.");
    case "injoignable": return { valable: null, texte: PHRASES_TICKET.injoignable };
  }
}

const SEP = "-|-";

/**
 * Les codes que CE téléphone a utilisés, du plus récent au plus ancien, lus dans
 * le journal des ventes : `date-|-heure-|-code-|-prix-|-ip-|-mac-|-…`. Il s'écrit
 * à la première connexion de tout ticket, papier compris : c'est le seul lien
 * qui reste entre un ticket de revendeur et un téléphone.
 */
export function codesDuTelephone(journal: (string | undefined)[], mac: string): string[] {
  return journal
    .map((nom) => (nom ?? "").split(SEP))
    .filter((c) => mac !== "" && (c[5] ?? "").toUpperCase() === mac && estUnTicket(c[2]))
    .map((c) => ({ code: c[2], quand: instant(`${c[0]} ${c[1]}`) ?? 0 }))
    .sort((a, b) => b.quand - a.quand)
    .map((c) => c.code);
}

/** Le premier téléphone à avoir connecté ce ticket, d'après le même journal ; "" s'il n'y est pas. */
export function premierTelephone(journal: (string | undefined)[], code: string): string {
  return (
    journal
      .map((nom) => (nom ?? "").split(SEP))
      .filter((c) => c[2] === code && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(c[5] ?? ""))
      .map((c) => ({ mac: c[5].toUpperCase(), quand: instant(`${c[0]} ${c[1]}`) ?? Infinity }))
      .sort((a, b) => a.quand - b.quand)[0]?.mac ?? ""
  );
}

/** Ni un compte d'itinérance (nommé d'après une MAC), ni un accès de paiement. */
export const estUnTicket = (nom: string | undefined): nom is string =>
  /^[A-Za-z0-9._-]{3,32}$/.test(nom ?? "") && !/^pay-[0-9a-f]{12}$/i.test(nom ?? "");

/** Les dates des `n` derniers jours, dans les deux écritures de RouterOS. */
export function derniersJours(aujourdhui: Date, n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const iso = new Date(aujourdhui.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    return [iso, isoToMikhmonComment(`${iso} 00:00:00`)!.slice(0, 11)];
  }).flat();
}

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
  injoignable: "Je n'arrive pas à interroger la borne Wi-Fi pour le moment. Réessayez dans quelques minutes.",
  trop: "Ce ticket a déjà été débloqué deux fois aujourd'hui, c'est la limite. Gardez votre code pour vous, et voyez le responsable du Wi-Fi.",
};
