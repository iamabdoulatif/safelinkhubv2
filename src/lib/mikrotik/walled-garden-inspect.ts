// Le walled-garden est-il RÉELLEMENT en place sur ce routeur ?
//
// Cas réel (YAHYA WIFI) : au clic sur « Recevoir le code », le portail affiche
// « Connexion à safelinkhub.io impossible depuis ce WiFi ». Ce message est le
// nôtre, et il dit la vérité : la requête n'a jamais quitté le réseau captif.
// Rien à voir avec le SMS — un client non authentifié n'a le droit de joindre
// que les hôtes du walled-garden, et safelinkhub.io n'y était pas (ou plus).
//
// Le walled-garden est pourtant réinstallé tout seul à chaque synchronisation…
// pour les routeurs qui se synchronisent. Un routeur resté longtemps hors
// contact, restauré depuis une sauvegarde, ou empoisonné par un environnement
// de développement (entrées « 0.0.0.0:3000 » — voir sanitizeAppHost) garde une
// liste périmée sans que rien ne le signale. D'où ce constat : on compare ce
// qui est POSÉ sur le routeur à ce qui DEVRAIT y être, et on nomme l'écart.
//
// Deux tables, deux rôles (voir walled-garden.ts) : la L7 (`walled-garden`,
// dst-host) couvre le HTTP, la L3 (`walled-garden ip`, port 443) le HTTPS.
// L'app est jointe en HTTPS : l'oubli de la seconde suffit à tout bloquer.

import { APP_PIN_COMMENT, missingPins, pinnedAddresses } from "./app-ip-pin";

type Row = Record<string, string | undefined>;

export const WALLED_GARDEN_COMMENT = "safelinkhub-walled-garden";

/** Commentaires de NOS entrées : tout le reste appartient à l'exploitant. */
const GERES: readonly string[] = [WALLED_GARDEN_COMMENT, APP_PIN_COMMENT];

/** Ce qui fait qu'une ligne en vaut une autre, toutes tables confondues. Une
 *  restriction de plus (server, src-address…) en fait une règle différente. */
const CHAMPS = [
  "server", "src-address", "src-address-list", "method", "path",
  "dst-host", "dst-address", "dst-address-list", "protocol", "dst-port", "action",
  "name", "type", "address", "forward-to", "match-subdomain", "address-list", "list",
];

function cle(row: Row): string {
  return CHAMPS.map((champ) => {
    const v = String(row[champ] ?? "").trim().toLowerCase();
    // Valeurs par défaut, que RouterOS affiche ou tait selon les versions.
    if (v === "no" || v === "false" || (champ === "type" && v === "a")) return "";
    return v === "yes" ? "true" : v;
  }).join("|");
}

/**
 * Nos copies en trop : même règle déjà posée, par nous ou par l'exploitant
 * (dont l'entrée est gardée). Ne sont PAS des doublons : la paire tcp + udp
 * d'un hôte (RouterOS refuse un port sans protocole) et les lignes dynamiques,
 * que le routeur crée lui-même pour chaque adresse d'un hôte.
 */
export function doublons(rows: Row[], geres = GERES): Row[] {
  const actives = rows.filter((r) => r.dynamic !== "true" && r.disabled !== "true");
  const aNous = (r: Row) => geres.includes(r.comment ?? "");
  const vues = new Set(actives.filter((r) => !aNous(r)).map(cle));
  return actives.filter((r) => {
    if (!aNous(r)) return false;
    const k = cle(r);
    if (vues.has(k)) return true;
    vues.add(k);
    return false;
  });
}

/** L'écart entre une table du routeur et ce qu'on y veut : rien d'autre n'est
 *  écrit. Seules nos lignes sont retirées (en double, périmées, désactivées). */
export function ecartRegles<T extends Row>(
  rows: Row[],
  voulues: T[],
  geres = GERES,
): { retirer: string[]; ajouter: T[] } {
  const posees = rows.filter((r) => r.dynamic !== "true");
  const enTrop = new Set(doublons(rows, geres));
  const attendues = new Set(voulues.map(cle));
  const presentes = new Set(posees.filter((r) => r.disabled !== "true").map(cle));
  return {
    retirer: posees
      .filter(
        (r) =>
          geres.includes(r.comment ?? "") &&
          (r.disabled === "true" || enTrop.has(r) || !attendues.has(cle(r))),
      )
      .flatMap((r) => r[".id"] ?? []),
    ajouter: voulues.filter((v) => !presentes.has(cle(v))),
  };
}

export type WalledGardenState = {
  /** Hôtes autorisés en L7 (HTTP), toutes entrées confondues. */
  poses: string[];
  /** Hôtes autorisés en L3 sur 443 (HTTPS). */
  posesIp: string[];
  /** Attendus mais absents de la table L7. */
  manquants: string[];
  /** Attendus mais absents de la table L3 — l'app devient injoignable en HTTPS. */
  manquantsIp: string[];
  /** Entrées posées par SafeLinkHub qui ne correspondent à aucun hôte attendu :
   *  reliquat d'un déploiement précédent ou d'un serveur de développement. */
  perimes: string[];
  /** Nos entrées posées plus d'une fois (copies en trop, les deux tables). */
  doublons: number;
  /** L'hôte de l'application est-il joignable dans les DEUX tables ? */
  appJoignable: boolean;
  /** Adresses de l'application acceptées en dur sur le routeur (ancrage). */
  ancrees: string[];
  /** Adresses attendues qui ne sont pas ancrées — la cause la plus fréquente
   *  d'un « la règle existe mais ne matche pas ». */
  ancrageManquant: string[];
};

function hosts(rows: Row[]): string[] {
  return rows
    .filter((r) => r.disabled !== "true")
    .map((r) => String(r["dst-host"] ?? "").trim().toLowerCase())
    .filter(Boolean);
}

export function inspectWalledGarden(
  l7Rows: Row[],
  ipRows: Row[],
  attendus: { l7: string[]; ip: string[]; appHost: string; addresses?: string[] },
): WalledGardenState {
  const poses = hosts(l7Rows);
  const posesIp = hosts(ipRows);
  const vus = new Set(poses);
  const vusIp = new Set(posesIp);
  const attenduSet = new Set([...attendus.l7, ...attendus.ip].map((h) => h.toLowerCase()));
  const app = attendus.appHost.toLowerCase();

  return {
    poses,
    posesIp,
    manquants: attendus.l7.filter((h) => !vus.has(h.toLowerCase())),
    manquantsIp: attendus.ip.filter((h) => !vusIp.has(h.toLowerCase())),
    perimes: [
      ...new Set(hosts([...l7Rows, ...ipRows].filter((r) => GERES.includes(r.comment ?? "")))),
    ].filter((h) => !attenduSet.has(h)),
    doublons: doublons(l7Rows).length + doublons(ipRows).length,
    appJoignable: vus.has(app) && vusIp.has(app),
    ancrees: pinnedAddresses(ipRows),
    ancrageManquant: missingPins(attendus.addresses ?? [], ipRows),
  };
}

/** Bloquant = l'app n'est pas joignable. Un hôte de paiement manquant gêne un
 *  rail donné ; l'app manquante empêche TOUTE vente, c'est autre chose. */
export function walledGardenBloquant(state: WalledGardenState): boolean {
  /* Autoriser l'application par son NOM ne suffit pas : encore faut-il que le
     routeur résolve ce nom vers l'adresse que le téléphone, lui, a obtenue.
     Sans ancrage par adresse, la règle existe et ne matche pas — c'est le cas
     qui a coûté le plus de temps sur YAHYA WIFI. */
  return !state.appJoignable || state.ancrageManquant.length > 0;
}

export function walledGardenIncomplet(state: WalledGardenState): boolean {
  return state.manquants.length > 0 || state.manquantsIp.length > 0;
}

/** Tout passe, mais il reste des entrées à nous qui n'ont rien à faire là. */
export function walledGardenANettoyer(state: WalledGardenState): boolean {
  return state.perimes.length > 0 || state.doublons > 0;
}

export function walledGardenDetail(state: WalledGardenState, appHost: string): string {
  const parts: string[] = [];
  if (state.ancrageManquant.length > 0) {
    parts.push(
      `${appHost} n'est pas ancré sur ce routeur : ses adresses (${state.ancrageManquant.join(", ")}) ne sont pas acceptées avant connexion. Autoriser le NOM ne suffit pas — le routeur doit résoudre ce nom vers exactement l'adresse que le téléphone obtient, et derrière Cloudflare les deux divergent. Le portail affiche alors « Connexion à ${appHost} impossible » alors que la règle par nom, elle, est bien là.`,
    );
  }
  if (!state.appJoignable) {
    parts.push(
      `${appHost} n'est pas autorisé avant connexion : le portail affiche « Connexion à ${appHost} impossible depuis ce WiFi » et aucun client ne peut acheter.`,
    );
  }
  if (state.manquants.length > 0) {
    parts.push(`Manque en HTTP : ${state.manquants.join(", ")}.`);
  }
  if (state.manquantsIp.length > 0) {
    parts.push(
      `Manque en HTTPS (port 443) : ${state.manquantsIp.join(", ")} — c'est par là que passe le portail.`,
    );
  }
  if (state.perimes.length > 0) {
    parts.push(
      `Entrées périmées à retirer : ${state.perimes.join(", ")} (reliquat d'une ancienne adresse d'application).`,
    );
  }
  if (state.doublons > 0) {
    parts.push(`${state.doublons} entrée(s) en double à retirer.`);
  }
  parts.push(
    "Le correctif remet la liste au complet, une seule entrée par règle, sans toucher à vos entrées manuelles.",
  );
  return parts.join(" ");
}
