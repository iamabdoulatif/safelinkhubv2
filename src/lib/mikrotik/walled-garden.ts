// Walled-garden du hotspot : hôtes qu'un client NON authentifié peut atteindre
// depuis la page de login (portail captif). Centralisé ici pour que le bootstrap
// (script RouterOS) et l'assignation d'un modèle (API RouterOS) déploient
// EXACTEMENT le même ensemble — plus de dérive entre les deux chemins.
//
// Objectif : rendre le paiement en ligne joignable. GeniusPay héberge le
// checkout ; on autorise aussi Wave (rail mobile-money dominant en CI, souvent
// atteint en redirection depuis le checkout). Ajoutez ici tout autre domaine de
// rail nécessaire (les paiements USSD ne passent pas par le web et n'en ont pas
// besoin).

import type { RouterOSClient } from "./client";
import { APP_PIN_COMMENT, pinCommands, sanitizeAppAddresses } from "./app-ip-pin";
import { ensurePaymentLane } from "./payment-lane";
import { WALLED_GARDEN_COMMENT, doublons, ecartRegles } from "./walled-garden-inspect";
import { resolveAppAddresses, resolveHostsIPv4 } from "@/lib/net/app-addresses";

export { WALLED_GARDEN_COMMENT };

// Catalogue des hôtes de paiement autorisés (hors app SafeLinkHub), groupés par
// rail. Ce catalogue alimente l'écran « Walled-garden » (Paramètres) où l'admin
// coche/décoche chaque hôte à installer. L'app SafeLinkHub, elle, est TOUJOURS
// déployée (jamais listée ici, donc jamais désactivable). On liste les hôtes
// vers lesquels le checkout redirige le navigateur du client.
// NON listé : cartes (Visa/Mastercard) — 3-D Secure redirige vers l'ACS de la
// banque émettrice (domaine arbitraire), non whitelistable derrière un portail
// captif. MTN MoMo direct reste surtout USSD/OTP (validation sur le téléphone,
// sans page web) ; le groupe MTN ci-dessous ne sert que si une page MoMoPay web
// est présentée, ou quand MTN est encaissé via un agrégateur (déjà couvert).
export type WalledGardenGroup = {
  /** Libellé du rail affiché dans l'écran de sélection. */
  group: string;
  /** Aide contextuelle (une phrase) affichée sous le titre du groupe. */
  description: string;
  hosts: string[];
};

export const WALLED_GARDEN_CATALOG: WalledGardenGroup[] = [
  {
    group: "GeniusPay (checkout)",
    description:
      "API sur pay.genius.ci, checkout servi sur geniuspay.ci — les deux domaines sont requis pour que la page de paiement s'ouvre.",
    hosts: ["pay.genius.ci", "*.genius.ci", "geniuspay.ci", "*.geniuspay.ci"],
  },
  {
    group: "Assets du checkout (CDN & polices)",
    description:
      "CSS Tailwind, libs JS et polices chargés par la page GeniusPay. Sans eux, le checkout s'affiche cassé.",
    hosts: ["cdn.tailwindcss.com", "cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"],
  },
  {
    group: "Paystack (agrégateur)",
    description:
      "GeniusPay délègue l'encaissement à Paystack (Wave, MTN, Moov, carte). Sans ces domaines, seul Orange Money passe. NB : le 3-D Secure carte peut rediriger hors whitelist.",
    hosts: ["paystack.com", "*.paystack.com", "paystack.co", "*.paystack.co", "checkout.paystack.com"],
  },
  {
    group: "CinetPay (agrégateur)",
    description:
      "Agrégateur CI (Orange, MTN, Moov, Wave, carte). Le client est redirigé vers checkout.cinetpay.com ; l'init passe par api-checkout.cinetpay.com.",
    hosts: ["cinetpay.com", "*.cinetpay.com"],
  },
  {
    group: "PawaPay (agrégateur)",
    description:
      "Agrégateur mobile money. Page hébergée où le client paie : paywith.pawapay.io (API sur api.pawapay.io).",
    hosts: ["pawapay.io", "*.pawapay.io"],
  },
  {
    group: "SasPay (agrégateur)",
    description:
      "Agrégateur CI (MTN push USSD, Moov, Orange, Wave). Init sur api.saspay.me (côté serveur) ; pages SasPay (saspay.me, checkout.saspay.me) joignables avant connexion, adresses épinglées. Wave/Orange redirigent ensuite vers leurs propres domaines (groupes Wave / Orange Money).",
    hosts: ["saspay.me", "*.saspay.me"],
  },
  {
    group: "PayDunya (agrégateur)",
    description:
      "Page de paiement PayDunya (app.paydunya.com). SasPay encaisse aussi Wave via PayDunya : après le paiement, le client passe par payment.paydunya.com (page de statut) avant de revenir au code. Derrière Cloudflare : autorisé par nom, jamais par adresse épinglée.",
    hosts: ["paydunya.com", "payment.paydunya.com", "*.paydunya.com"],
  },
  {
    group: "SebPay (agrégateur)",
    description:
      "Agrégateur CI (Wave, Orange, MTN, Moov). Page de paiement sur app.sebpay.africa, utilisée quand SebPay n'a pas encore autorisé l'API directe. Wave/Orange redirigent ensuite vers leurs propres domaines.",
    hosts: ["sebpay.africa", "*.sebpay.africa", "sebpay.bj", "*.sebpay.bj"],
  },
  {
    group: "FeexPay (agrégateur)",
    description:
      "Agrégateur Bénin / Côte d'Ivoire (Wave, Orange, MTN, Moov, Djamo). Le client va sur la page de l'opérateur ; feexpay.me ne sert que de page de confirmation par défaut.",
    hosts: ["feexpay.me", "*.feexpay.me"],
  },
  {
    group: "PaiementPro",
    description:
      "Passerelle GeniusPay pour Orange, MTN et Moov (Côte d'Ivoire) : page sur www.paiementpro.net. Son formulaire MTN/Moov tourne en jQuery chargé depuis ajax.googleapis.com, cdnjs et code.jquery.com — sans eux il ne réagit pas (MTN bloqué, 13/10/2026).",
    hosts: [
      "paiementpro.net",
      "*.paiementpro.net",
      "ajax.googleapis.com",
      "cdnjs.cloudflare.com",
      "code.jquery.com",
    ],
  },
  {
    group: "Djamo",
    description:
      "Paiement Djamo via GeniusPay : lien universel p.djamo.com qui ouvre l'app Djamo (iPhone et Android). L'API de l'app vit sur *.djamo.io (apiv2-/authv2-/atlas-production-civ, relevés au DNS de MOSQUEE-ADJA le 08/12/2026) — sans elle, l'app ouverte depuis le portail affiche une erreur. Serveurs NOMMÉS en plus des jokers : ouverts par adresse dès l'installation.",
    hosts: [
      "djamo.com",
      "*.djamo.com",
      "djamo.io",
      "apiv2-production-civ.djamo.io",
      "authv2-production-civ.djamo.io",
      "atlas-production-civ.djamo.io",
      "*.djamo.io",
    ],
  },
  {
    group: "Wave",
    description: "Redirection directe vers wave.com depuis le checkout.",
    hosts: ["wave.com", "*.wave.com"],
  },
  {
    group: "Orange Money",
    description: "Orange Money Web Payment (+ variantes CI *.orange.ci).",
    hosts: ["webpayment.orange-money.com", "*.orange-money.com", "*.orange.ci"],
  },
  {
    group: "Moov Money (Moov Africa)",
    description:
      "Page de validation web Moov Africa (.ci / .com selon le pays) + serveurs de l'app Moov Money / Flooz CI (*.greenpayci.com : crm., routinecommercial.) — sans eux l'app ouverte depuis le portail n'a pas de réseau. Serveurs NOMMÉS en plus des jokers : ouverts par adresse dès l'installation, même si le téléphone a l'adresse en cache (crm./routinecommercial. = 51.75.95.225, jamais vue au DNS de MOSQUEE-ADJA le 08/12/2026).",
    hosts: [
      "moov-africa.ci",
      "www.moov-africa.ci",
      "*.moov-africa.ci",
      "*.moov-africa.com",
      "greenpayci.com",
      "www.greenpayci.com",
      "crm.greenpayci.com",
      "routinecommercial.greenpayci.com",
      "*.greenpayci.com",
    ],
  },
  {
    group: "MTN MoMo",
    description:
      "App MoMo (MTN) : son API vit sur *.momo.africa (mobile.momo.africa, appbiz.momo.africa) — sans elle, l'app ouverte depuis le portail affiche « Erreur réseau » et la demande de paiement ne peut pas être validée (MOSQUEE-ADJA, 07/12/2026). Serveurs NOMMÉS en plus des jokers : ouverts par adresse dès l'installation (mobile./www. derrière Azure Front Door). mtnmymomo.onelink.me : lien qui ouvre l'app depuis le portail. *.mtn.com / *.mtn.ci : pages web MoMoPay.",
    hosts: [
      "momo.mtn.com",
      "momo.mtn.ci",
      "*.mtn.com",
      "*.mtn.ci",
      "momo.africa",
      "appbiz.momo.africa",
      "mobile.momo.africa",
      "app.momo.africa",
      "www.momo.africa",
      "*.momo.africa",
      "mtnmymomo.onelink.me",
      // Lien « l'application MoMo » de la page Paystack : redirige vers la
      // fiche de l'app (App Store / Play Store). Bloqué = page blanche (02/01/2027).
      "mymtnapp2.mtn.co.ug",
    ],
  },
  {
    group: "App Store (iPhone)",
    description:
      "Fiche App Store des apps MoMo et Moov Money : sur iPhone, c'est elle qui propose « Ouvrir ». Play Store non listé : ses adresses sont celles de Google, l'autoriser ouvrirait d'autres sites sans code.",
    hosts: ["apps.apple.com"],
  },
  // NB : PAS de Wassoya ici. Wassoya est la passerelle SMS appelée CÔTÉ SERVEUR
  // (safelinkhub.io → api.wassoya.com) pour envoyer les codes ; le navigateur du
  // client ne joint jamais Wassoya → aucun hôte à whitelister au portail.
];

// Liste plate dédoublonnée des hôtes de paiement, dérivée du catalogue —
// l'ensemble complet potentiellement installable (avant filtrage par org).
export const PAYMENT_WALLED_GARDEN_HOSTS: string[] = [
  ...new Set(WALLED_GARDEN_CATALOG.flatMap((g) => g.hosts)),
];

// ⚠️ NE PAS whitelister les hôtes de DÉTECTION de portail captif d'Apple
// (captive.apple.com, www.apple.com, www.appleiphonecell.com, www.itools.info,
// www.ibook.info, www.airport.us, www.thinkdifferent.us).
//
// Pourquoi : la sonde iOS interroge http://captive.apple.com/hotspot-detect.html
// dès la connexion Wi-Fi. Si elle est INTERCEPTÉE par le hotspot (redirigée vers
// la page de login), iOS ouvre AUTOMATIQUEMENT son mini-navigateur (CNA) → le
// portail « jaillit » tout seul sur l'iPhone. Si au contraire on autorise ces
// hôtes, la sonde atteint Apple, reçoit sa vraie page « Success », iOS croit le
// réseau EN LIGNE et n'ouvre RIEN. C'est le comportement voulu : auto-pop.
//
// Le mini-navigateur CNA gère mal le checkout Paystack / 3-D Secure, MAIS le
// portail ouvre désormais le checkout dans un NOUVEL onglet (échappe au CNA vers
// le vrai Safari) — donc plus besoin du contournement « whitelister Apple » qui
// supprimait le pop-up. On récupère les deux : portail auto-affiché + paiement.
//
// (Android connectivitycheck.gstatic.com / Windows msftconnecttest.com ne sont
// pas non plus whitelistés — même logique : là le portail s'ouvre déjà seul.)

/**
 * Ensemble complet du walled-garden pour une install : app + hôtes de paiement
 * NON désactivés par l'org. `disabledHosts` = hôtes explicitement décochés dans
 * Paramètres → Walled-garden. L'app SafeLinkHub reste TOUJOURS incluse (elle
 * n'est jamais dans le catalogue, donc jamais filtrable).
 */
// Domaine public canonique du SaaS — dernier recours quand l'environnement qui
// réconcilie fournit un hôte NON JOIGNABLE depuis un routeur. Cas réel : un dev
// server (NEXT_PUBLIC_APP_URL=http://0.0.0.0:3000) branché sur la vraie base a
// installé dst-host="0.0.0.0:3000" + "*.0.0.0.0:3000" sur un routeur de prod →
// safelinkhub.io jamais autorisé → paiement du portail bloqué (« Connexion au
// serveur impossible »). On préfère installer le domaine canonique plutôt
// qu'une entrée poubelle.
const CANONICAL_APP_HOST = "safelinkhub.io";

/** Hôte app nettoyé : port retiré (dst-host = nom seul), et repli sur le
 * domaine canonique si l'hôte est local/dev (0.0.0.0, localhost, 127.x, ::1). */
function sanitizeAppHost(appHost: string): string {
  const host = appHost
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "") // IPv6 entre crochets
    .replace(/:\d+$/, ""); // dst-host ne porte jamais de port
  if (
    !host ||
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.startsWith("127.")
  ) {
    return CANONICAL_APP_HOST;
  }
  return host;
}

/**
 * Les hôtes posés dans la table HTTP, jokers compris, écrits tels quels.
 *
 * Un `dst-host` est un JOKER (`*`, `?`) : « *.genius.ci ». Ce n'est une
 * expression régulière que s'il commence par « : ». On a longtemps posé
 * « .*\.genius\.ci », croyant « *. » refusé : l'entrée était acceptée et ne
 * laissait passer PERSONNE (essai du 24/12/2026 avec un vrai client de hotspot,
 * RouterOS 7.23 et 6.49 : « *. » passe, « .*\. » renvoie au portail). Le
 * refus supposé venait d'un diagnostic qui mélangeait deux lectures — voir
 * RouterOSClient.chacunSonTour.
 */
export function walledGardenHosts(appHost: string, disabledHosts: string[] = []): string[] {
  const disabled = new Set(disabledHosts);
  const payment = PAYMENT_WALLED_GARDEN_HOSTS.filter((host) => !disabled.has(host));
  const cleanAppHost = sanitizeAppHost(appHost);
  const hosts = [cleanAppHost, `*.${cleanAppHost}`, ...payment];
  // Dédoublonne en préservant l'ordre (appHost pourrait recouper un motif).
  return [...new Set(hosts.filter(Boolean))];
}

// Hôte joker (*.domaine / a?b.tld) : accepté par le walled-garden L7
// (dst-host supporte * et ?), mais PAS résolvable en DNS → pas d'entrée
// « walled-garden ip » dst-host possible pour lui (voir wildcardDomains).
function isWildcardHost(host: string): boolean {
  return /[*?]/.test(host);
}

/** Liste d'adresses alimentée par le DNS du routeur pour les sous-domaines
 * des rails de paiement, acceptée par `walled-garden ip` (443). */
export const WALLED_GARDEN_ADDRESS_LIST = "safelinkhub-walled-garden";

/**
 * Hôtes de paiement dont les adresses sont ÉPINGLÉES par SafeLinkHub dans la
 * liste du walled-garden, en plus de l'alimentation par le DNS du routeur.
 *
 * Pourquoi : la liste ne se remplit que quand le routeur VOIT la question DNS.
 * Un téléphone qui a déjà l'adresse en cache (Chrome, iOS) ne redemande rien :
 * la connexion part vers une adresse absente de la liste → rejet. Constaté le
 * 12/10/2026 sur RUE-NICOLAS : qr.pay.wave.com « Ce site est inaccessible »
 * (ERR_CONNECTION_FAILED) en pleine voie de paiement, aucune trace de Wave
 * dans le cache DNS du routeur. Wave est derrière une adresse anycast stable
 * (34.96.118.9) : l'épingler supprime cette dépendance, comme app-ip-pin le
 * fait pour safelinkhub.io. Clé = joker du catalogue qui les couvre (si l'org
 * décoche ce joker, on n'épingle pas).
 */
const PINNED_PAYMENT_HOSTS: Record<string, string[]> = {
  "*.wave.com": ["pay.wave.com", "qr.pay.wave.com", "api.wave.com"],
  "wave.com": ["wave.com"],
  // SasPay : serveurs dédiés (169.58.74.205 site/app/checkout, 141.95.162.168
  // API OVH), pas un CDN partagé → épinglage sans ouvrir d'autres sites.
  // (pay.saspay.me n'existe pas en DNS au 06/12/2026.)
  "*.saspay.me": ["app.saspay.me", "checkout.saspay.me", "api.saspay.me"],
  "saspay.me": ["saspay.me"],
  // Serveur dédié MTN (212.88.125.200).
  "mymtnapp2.mtn.co.ug": ["mymtnapp2.mtn.co.ug"],
};

/** Adresses IPv4 des hôtes épinglés non décochés (échecs de résolution ignorés). */
export async function resolvePinnedPaymentAddresses(disabledHosts: string[] = []): Promise<string[]> {
  const disabled = new Set(disabledHosts);
  const hosts = Object.entries(PINNED_PAYMENT_HOSTS)
    .filter(([key]) => !disabled.has(key))
    .flatMap(([, list]) => list);
  return resolveHostsIPv4(hosts);
}

/** Résolveur vers lequel le routeur transfère ces domaines (une entrée DNS
 * FWD exige un forward-to). Public et déjà remis aux téléphones par le DHCP
 * des routeurs auto-configurés. */
const WILDCARD_FORWARD_TO = "1.1.1.1";

/** Durée de vie ajoutée aux adresses apprises par le DNS, au-delà du TTL de
 * la réponse : le temps d'un paiement, pas plus. */
const ADDRESS_LIST_EXTRA_TIME = "10m";

/**
 * Domaines dont TOUS les sous-domaines doivent passer en HTTPS avant
 * connexion : « *.wave.com » → « wave.com ». Dérivés des jokers du catalogue
 * de paiement (jamais de l'app : elle est ancrée par adresse, app-ip-pin).
 *
 * Pourquoi : un joker n'est pas résolvable, donc il n'existait QUE dans le
 * walled-garden L7 (HTTP). En HTTPS, seul `wave.com` nu passait : la page
 * Wave (pay.wave.com) et l'API de l'app Wave (api.wave.com) étaient bloquées
 * → le client restait devant une page blanche après avoir choisi Wave
 * (RUE-NICOLAS, 12/10/2026). RouterOS 7 sait résoudre ce cas : une entrée DNS
 * statique `type=FWD match-subdomain=yes address-list=…` ajoute à la liste
 * l'adresse de CHAQUE sous-domaine qu'un téléphone résout (le hotspot
 * redirige tout le DNS des clients vers le routeur), et `walled-garden ip`
 * accepte cette liste. Sur RouterOS 6 ces entrées sont refusées : aucun
 * changement par rapport à avant (HTTP seul), et le refus est rapporté.
 */
export function wildcardDomains(disabledHosts: string[] = []): string[] {
  const disabled = new Set(disabledHosts);
  return [
    ...new Set(
      PAYMENT_WALLED_GARDEN_HOSTS.filter((h) => h.startsWith("*.") && !disabled.has(h)).map((h) =>
        h.slice(2),
      ),
    ),
  ];
}

/**
 * Toutes les entrées DNS FWD qui alimentent la liste d'adresses du
 * walled-garden : les jokers (sous-domaines compris) ET les hôtes concrets
 * (cdn.tailwindcss.com, fonts.googleapis.com…) que ne couvre aucun joker.
 *
 * Pourquoi les concrets aussi : un téléphone dans la VOIE DE PAIEMENT
 * (payment-lane.ts) est authentifié — le walled-garden du hotspot ne
 * s'applique plus à lui, seule la liste d'adresses compte. Sans les hôtes
 * concrets, la page GeniusPay (Orange/MTN/Moov) perdait sa mise en forme
 * (Tailwind, jsDelivr, Google Fonts rejetés) : « Geni » géant, page cassée
 * (RUE-NICOLAS, 13/10/2026).
 */
export function addressListDnsEntries(
  disabledHosts: string[] = [],
): { name: string; matchSubdomain: boolean }[] {
  const disabled = new Set(disabledHosts);
  const hosts = PAYMENT_WALLED_GARDEN_HOSTS.filter((h) => !disabled.has(h));
  const wild = wildcardDomains(disabledHosts);
  const covered = (h: string) => wild.some((d) => h === d || h.endsWith(`.${d}`));
  return [
    ...wild.map((name) => ({ name, matchSubdomain: true })),
    ...[...new Set(hosts.filter((h) => !h.startsWith("*.") && !covered(h)))].map((name) => ({
      name,
      matchSubdomain: false,
    })),
  ];
}

/**
 * Le walled-garden L7 (`/ip hotspot walled-garden`, dst-host) couvre bien le
 * HTTP, mais le HTTPS pré-auth est capricieux (matching SNI selon les
 * versions/situations RouterOS — cas réel : le fetch du portail vers
 * https://safelinkhub.io échouait en « Failed to fetch »). Le correctif
 * standard : doubler chaque hôte CONCRET d'une entrée
 * `/ip hotspot walled-garden ip` (action=accept, dst-host résolu en DNS →
 * entrée dynamique par IP) limitée au port 443 (tcp + udp pour HTTP/3),
 * pour ne pas ouvrir tout le trafic vers des IP partagées (Cloudflare…).
 * Les hôtes jokers restent L7-seulement (non résolvables).
 */
function walledGardenIpEntries(appHost: string, disabledHosts: string[] = []): string[] {
  return walledGardenHosts(appHost, disabledHosts).filter((h) => !isWildcardHost(h));
}

/**
 * Bloc de script RouterOS (bootstrap) : purge les entrées gérées par leur
 * commentaire puis les ré-ajoute — idempotent à chaque bootstrap. Déploie les
 * DEUX tables : walled-garden (L7, HTTP/HTTPS-SNI) + walled-garden ip
 * (L3 dynamique via DNS, indispensable au fetch HTTPS du portail).
 */
export function walledGardenScriptLines(appHost: string, disabledHosts: string[] = []): string {
  const adds = walledGardenHosts(appHost, disabledHosts)
    .map(
      (h) =>
        `/ip hotspot walled-garden add dst-host="${h}" action=allow comment="${WALLED_GARDEN_COMMENT}"`,
    )
    .join("\n");
  const ipAdds = walledGardenIpEntries(appHost, disabledHosts)
    .flatMap((h) => [
      `/ip hotspot walled-garden ip add dst-host="${h}" action=accept protocol=tcp dst-port=443 comment="${WALLED_GARDEN_COMMENT}"`,
      `/ip hotspot walled-garden ip add dst-host="${h}" action=accept protocol=udp dst-port=443 comment="${WALLED_GARDEN_COMMENT}"`,
    ])
    .join("\n");
  // Jokers : DNS FWD match-subdomain → liste d'adresses → walled-garden ip.
  // Chaque ligne est protégée : sur RouterOS 6 (paramètres inconnus) le
  // bootstrap continue au lieu de s'arrêter là.
  const wildcardAdds = [
    // Marge après expiration du TTL DNS : une session TLS (checkout Wave)
    // qui dure plus que le TTL ne doit pas être coupée au milieu.
    `:do { /ip dns set address-list-extra-time=${ADDRESS_LIST_EXTRA_TIME} } on-error={}`,
    ...addressListDnsEntries(disabledHosts).map(
      ({ name: d, matchSubdomain }) =>
        `:do { /ip dns static add name="${d}" type=FWD forward-to=${WILDCARD_FORWARD_TO} match-subdomain=${matchSubdomain ? "yes" : "no"} address-list="${WALLED_GARDEN_ADDRESS_LIST}" comment="${WALLED_GARDEN_COMMENT}" } on-error={ :log warning "SafeLinkHub walled-garden: DNS FWD ${d} refuse" }`,
    ),
    ...["tcp", "udp"].map(
      (proto) =>
        `:do { /ip hotspot walled-garden ip add dst-address-list="${WALLED_GARDEN_ADDRESS_LIST}" action=accept protocol=${proto} dst-port=443 comment="${WALLED_GARDEN_COMMENT}" } on-error={ :log warning "SafeLinkHub walled-garden: address-list ${proto} refuse" }`,
    ),
  ].join("\n");
  return [
    `/ip hotspot walled-garden remove [find comment="${WALLED_GARDEN_COMMENT}"]`,
    adds,
    `/ip hotspot walled-garden ip remove [find comment="${WALLED_GARDEN_COMMENT}"]`,
    `/ip dns static remove [find comment="${WALLED_GARDEN_COMMENT}"]`,
    ipAdds,
    wildcardAdds,
  ].join("\n");
}

// Routeurs déjà réconciliés pendant la vie de ce process, → la clé = la liste
// d'hôtes courante. Un changement de liste (nouveau déploiement) invalide la
// clé → chaque routeur est re-réconcilié UNE fois à sa prochaine sync. Vidé au
// cold start. Évite de relire quatre tables à chaque health-check.
// Sur globalThis : Next empaquette chaque route à part, une variable de module
// ne serait pas partagée entre la synchro, le paiement et les pages.
type Passage = { cle: string; valableJusqua: number; enCours: boolean };
const g = globalThis as { __slhWalledGarden?: Map<string, Passage> };
const passages = (g.__slhWalledGarden ??= new Map());

/** Voie de paiement refusée : on réessaie, mais pas à chaque synchro. */
const REPRISE_VOIE_MS = 10 * 60 * 1000;

/**
 * Réconcilie le walled-garden d'un routeur AU PLUS une fois par (routeur, liste
 * d'hôtes) et par process — à appeler sur chaque sync réussie (voir
 * syncRouterStats). C'est le mécanisme d'installation AUTOMATIQUE : dès qu'on
 * modifie la liste et redéploie, tous les routeurs déjà en service reçoivent la
 * mise à jour à leur prochain passage de health-check, sans action manuelle.
 * Réutilise la connexion existante (pas de tunnel supplémentaire).
 */
export async function reconcileWalledGardenOnce(
  client: RouterOSClient,
  appHost: string,
  routerId: string,
  disabledHosts: string[] = [],
): Promise<void> {
  // La clé inclut la liste effective : décocher un hôte dans Paramètres change
  // la clé → le routeur est re-réconcilié UNE fois à sa prochaine sync. Le
  // préfixe de version invalide aussi la clé quand la FORME des entrées change
  // (ex. ajout des entrées walled-garden ip pour l'HTTPS), pas juste la liste.
  /* La clé porte AUSSI les adresses ancrées : si Cloudflare change d'adresse,
     la clé change et chaque routeur est ré-ancré à son prochain passage. Sans
     cela, un routeur resterait sur une adresse morte jusqu'au redémarrage du
     processus. */
  const adresses = await resolveAppAddresses(appHost).catch(() => [] as string[]);
  const pinnedPayment = await resolvePinnedPaymentAddresses(disabledHosts);
  const key = `wg-v8|${walledGardenHosts(appHost, disabledHosts).join(",")}|${adresses.join(",")}|${pinnedPayment.join(",")}`;
  const dernier = passages.get(routerId);
  if (dernier?.cle === key && Date.now() < dernier.valableJusqua) return;
  // Un seul passage à la fois par routeur : la synchro planifiée, la page
  // ouverte (toutes les 30 s) et un paiement tombaient ensemble après chaque
  // déploiement, d'où des entrées en double et une voie de paiement refusée
  // (« entry already exists », 40 routeurs le 24/12/2026).
  if (dernier?.enCours) return;
  passages.set(routerId, { cle: "", valableJusqua: 0, enCours: true });
  try {
    passages.set(routerId, {
      cle: key,
      valableJusqua: (await poserListeEtVoie(client, appHost, routerId, disabledHosts, adresses))
        ? Infinity
        : Date.now() + REPRISE_VOIE_MS,
      enCours: false,
    });
  } catch (err) {
    passages.delete(routerId); // rien n'est acquis : à refaire à la prochaine synchro
    throw err;
  }
}

/** false = liste posée, mais voie de paiement refusée par le routeur. */
async function poserListeEtVoie(
  client: RouterOSClient,
  appHost: string,
  routerId: string,
  disabledHosts: string[],
  adresses: string[],
): Promise<boolean> {
  await ensureWalledGarden(client, appHost, disabledHosts);
  // Voie de paiement (session restreinte pour l'app Wave depuis la fenêtre
  // Wi-Fi captive) — voir payment-lane.ts. Dépend de la liste d'adresses du
  // walled-garden posée juste au-dessus.
  return ensurePaymentLane(client, sanitizeAppAddresses(adresses), WALLED_GARDEN_ADDRESS_LIST).then(
    () => true,
    (err: unknown) => {
      console.error(
        JSON.stringify({
          level: "warn",
          msg: "payment lane install failed",
          routerId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return false;
    },
  );
}

export type WalledGardenResult = {
  /** Hôtes en place dans la table HTTP à la fin du passage (déjà là ou posés). */
  added: string[];
  /** Entrées à nous retirées : en double, périmées ou désactivées. */
  removed: number;
  /** Adresses de l'application épinglées sur le routeur (DNS + autorisation).
   *  Vide si la résolution a échoué côté SafeLinkHub. */
  pinned: string[];
  /** Entrées REFUSÉES par le routeur, avec la raison qu'il a donnée.
   *  Longtemps avalées en silence : c'est ainsi qu'un walled-garden a pu
   *  rester incomplet malgré des dizaines de réinstallations. Ce qui échoue
   *  doit se voir. */
  failed: { host: string; reason: string }[];
};

type Ligne = Record<string, string>;

/** Envoie les commandes par salves taguées ; chaque refus reste individuel. */
async function envoyer(client: RouterOSClient, commandes: string[][], timeoutMs: number) {
  const resultats: PromiseSettledResult<unknown>[] = [];
  for (let i = 0; i < commandes.length; i += 25) {
    resultats.push(...(await client.talkBatch(commandes.slice(i, i + 25), timeoutMs)));
  }
  return resultats;
}

const retraits = (path: string, ids: string[]) => ids.map((id) => [`${path}/remove`, `=numbers=${id}`]);

/**
 * Met le walled-garden du routeur au niveau de la liste courante, en n'écrivant
 * QUE L'ÉCART : ce qui manque est ajouté, nos copies en trop et nos entrées
 * périmées sont retirées, le reste n'est pas touché. Avant, tout était purgé
 * puis reposé (~380 écritures, près d'une minute pendant laquelle un client
 * pouvait ne plus joindre le paiement). Les entrées sans notre commentaire ne
 * sont jamais modifiées.
 *
 * Lève si une table est illisible : sans l'avoir lue, on ne sait pas quoi
 * écrire, et la prendre pour vide y ajoutait une deuxième copie de tout.
 */
export async function ensureWalledGarden(
  client: RouterOSClient,
  appHost: string,
  disabledHosts: string[] = [],
  timeoutMs = 15000,
): Promise<WalledGardenResult> {
  const comment = WALLED_GARDEN_COMMENT;
  const l7 = walledGardenHosts(appHost, disabledHosts);
  /* ANCRAGE PAR ADRESSE — voir app-ip-pin.ts. Autoriser l'application par son
     NOM suppose que le routeur sache résoudre ce nom, et que le téléphone
     tombe sur la même adresse que lui. Derrière Cloudflare, ça ne tient pas :
     la règle existe, elle ne matche pas, et le portail affiche « Connexion à
     safelinkhub.io impossible » alors que le diagnostic voit la règle. On
     donne donc au routeur les adresses résolues ICI : le DNS du routeur les
     sert aux téléphones, et le walled-garden les accepte en dur. */
  const pinned = await resolveAppAddresses(appHost).catch(() => [] as string[]);
  const ancrage = (path: string): Ligne[] =>
    pinCommands(sanitizeAppHost(appHost), pinned)
      .filter(([cmd]) => cmd === `${path}/add`)
      .map(([, ...mots]) => Object.fromEntries(mots.map((m) => m.slice(1).split(/=(.*)/, 2))));
  // Résolution ratée : on garde l'ancrage en place plutôt que de le retirer.
  const geres = pinned.length > 0 ? [WALLED_GARDEN_COMMENT, APP_PIN_COMMENT] : [WALLED_GARDEN_COMMENT];

  // tcp + udp 443 (TLS + HTTP/3) : RouterOS refuse un port sans protocole,
  // une entrée unique par hôte est donc impossible ici.
  const https = (cible: Ligne): Ligne[] =>
    ["tcp", "udp"].map((protocol) => ({ ...cible, action: "accept", protocol, "dst-port": "443", comment }));

  // [table, filtre de lecture, lignes voulues]. Les deux tables du hotspot sont
  // lues en entier (une entrée identique de l'exploitant compte) ; le DNS et les
  // listes d'adresses peuvent porter des milliers de lignes : les nôtres seules.
  const tables: [string, string[], Ligne[]][] = [
    ["/ip/hotspot/walled-garden", [], l7.map((h) => ({ "dst-host": h, action: "allow", comment }))],
    [
      "/ip/hotspot/walled-garden/ip",
      [],
      [
        // Hôtes concrets : voir walledGardenIpEntries.
        ...walledGardenIpEntries(appHost, disabledHosts).flatMap((h) => https({ "dst-host": h })),
        // Jokers du catalogue (*.wave.com…) : voir wildcardDomains.
        ...https({ "dst-address-list": WALLED_GARDEN_ADDRESS_LIST }),
        ...ancrage("/ip/hotspot/walled-garden/ip"),
      ],
    ],
    [
      "/ip/dns/static",
      [`?comment=${WALLED_GARDEN_COMMENT}`, `?comment=${APP_PIN_COMMENT}`, "?#|"],
      [
        ...addressListDnsEntries(disabledHosts).map(({ name, matchSubdomain }) => ({
          name,
          type: "FWD",
          "forward-to": WILDCARD_FORWARD_TO,
          "match-subdomain": matchSubdomain ? "yes" : "no",
          "address-list": WALLED_GARDEN_ADDRESS_LIST,
          comment,
        })),
        ...ancrage("/ip/dns/static"),
      ],
    ],
    [
      // Seules NOS entrées statiques ; les dynamiques nourries par le DNS
      // portent « created for … » et restent.
      "/ip/firewall/address-list",
      [`?comment=${WALLED_GARDEN_COMMENT}`],
      (await resolvePinnedPaymentAddresses(disabledHosts)).map((address) => ({
        list: WALLED_GARDEN_ADDRESS_LIST,
        address,
        comment,
      })),
    ],
  ];

  const failed: { host: string; reason: string }[] = [];
  let removed = 0;
  for (const [path, filtre, voulues] of tables) {
    const lire = () => client.talk([`${path}/print`, ...filtre], timeoutMs);
    const { retirer, ajouter } = ecartRegles(await lire(), voulues, geres);
    await envoyer(client, retraits(path, retirer), timeoutMs);
    removed += retirer.length;
    if (ajouter.length === 0) continue;

    if (path === "/ip/dns/static") {
      await client
        .talk(["/ip/dns/set", `=address-list-extra-time=${ADDRESS_LIST_EXTRA_TIME}`], timeoutMs)
        .catch(() => {});
    }
    const resultats = await envoyer(
      client,
      ajouter.map((l) => [`${path}/add`, ...Object.entries(l).map(([k, v]) => `=${k}=${v}`)]),
      timeoutMs,
    );
    resultats.forEach((r, i) => {
      if (r.status === "fulfilled") return;
      const l = ajouter[i];
      const cible = l["dst-host"] ?? l["dst-address"] ?? l["dst-address-list"] ?? l.name ?? l.address;
      failed.push({
        host: l.protocol ? `${cible} (${l.protocol}/443)` : l.type ? `${cible} (DNS FWD)` : cible,
        reason: r.reason instanceof Error ? r.reason.message : "refus du routeur",
      });
    });
    // Un autre passage (contrôle de santé, bouton, paiement) a pu poser les
    // mêmes lignes pendant celui-ci : on relit et on ne garde qu'une copie.
    const copies = doublons(await lire(), geres).flatMap((r) => r[".id"] ?? []);
    await envoyer(client, retraits(path, copies), timeoutMs);
  }

  const refuses = new Set(failed.map((f) => f.host));
  return { added: l7.filter((h) => !refuses.has(h)), removed, failed, pinned };
}
