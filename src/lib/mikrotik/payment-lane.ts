// VOIE DE PAIEMENT : une session hotspot RESTREINTE, le temps de payer.
//
// Le problème qu'elle résout (RUE-NICOLAS, 12/10/2026) : un client pas encore
// authentifié n'a d'internet que depuis son NAVIGATEUR, vers le walled-garden.
// L'app Wave, elle, n'a aucun réseau — « Ouverture de l'application Wave… »
// n'aboutit jamais pour un client sans data mobile. Et sur iPhone, la fenêtre
// « Wi-Fi captif » (CNA) interdit de lancer une app : il faut que iOS voie le
// réseau EN LIGNE (sonde captive.apple.com → « Success ») pour afficher
// « Terminé », rendre la main au téléphone et laisser l'app Wave utiliser le
// Wi-Fi.
//
// Mécanique RouterOS :
//   • profil hotspot `slh-paiement` : session de 10 min, chaque client logué
//     est inscrit dans l'address-list `slh-paiement` ; PAS de mac-cookie,
//     sinon un client qui abandonne serait re-logué dans la voie restreinte
//     (sans portail ni internet) à chacun de ses retours ;
//   • pare-feu forward (en tête) : un client de cette liste n'atteint QUE la
//     liste du walled-garden (rails de paiement, nourrie par le DNS — voir
//     walled-garden.ts) et la liste `slh-paiement-ok` (sondes de connectivité
//     iOS/Android + adresses de l'app) ; tout le reste est rejeté ;
//   • ouverture : /pay crée un user `pay-<mac>` et le logue par l'API
//     (`/ip/hotspot/active/login`, comme l'auto-login après paiement) ;
//   • fermeture : à l'honneur de la commande (fulfill), avant le login du
//     vrai code — sinon la session restreinte masquerait le ticket. Le user
//     porte limit-uptime=10m : abandonné, il ne peut plus servir.
//
// Déploiement : `ensurePaymentLane` (API) est appelé par la réconciliation
// automatique du walled-garden (walled-garden.ts) sur chaque routeur
// RouterOS 7 doté d'un hotspot ; `paymentLaneScriptLines` est la même chose
// en script CLI (installation manuelle). `openPaymentLane` n'ouvre une voie
// QUE si le profil existe sur le routeur (sinon, comportement inchangé).

import type { RouterOSClient } from "./client";

export const PAYMENT_LANE_PROFILE = "slh-paiement";
export const PAYMENT_LANE_LIST = "slh-paiement";
export const PAYMENT_LANE_OK_LIST = "slh-paiement-ok";
export const PAYMENT_LANE_COMMENT = "safelinkhub-paiement";
export const PAYMENT_LANE_SESSION = "10m";

// Sondes de connectivité iOS : tant qu'elles échouent, iOS garde la fenêtre
// captive ouverte. Autorisées SEULEMENT pour la voie de paiement — jamais dans
// le walled-garden, sinon le portail ne « jaillit » plus (voir walled-garden.ts).
export const CONNECTIVITY_PROBE_HOSTS = [
  "captive.apple.com",
  "www.apple.com",
  "www.appleiphonecell.com",
  "www.itools.info",
  "www.ibook.info",
  "www.airport.us",
  "www.thinkdifferent.us",
];

// Réseau d'Apple (17.0.0.0/8, tout à Apple ; captive.apple.com →
// captive.g.aaplimg.com = 17.253.x). Les sondes ci-dessus ne s'ouvrent que si
// l'iPhone les résout par le DNS du routeur ; avec l'adresse en CACHE (Wi-Fi
// rejoint, données mobiles avant…), la sonde était rejetée → fenêtre en ✕,
// iOS « hors ligne », aucune app ne s'ouvrait (MOSQUEE-ADJA 08/12/2026 07:52 :
// adresses de la sonde ajoutées à 07:56, après l'essai). Posé en dur : ✓
// garanti dans la voie (et l'App Store joignable pour installer l'app).
export const APPLE_NETWORKS = ["17.0.0.0/8"];

// Sondes ANDROID : c'est l'inverse, elles doivent ÉCHOUER dans la voie. La
// fenêtre « Se connecter à <Wi-Fi> » d'Android re-sonde après chaque page
// chargée (http://…/generate_204) et SE FERME dès qu'elle reçoit 204 : le
// client se retrouvait dans les réglages Wi-Fi en plein paiement, sans pouvoir
// finir (vidéo du 07/12/2026). Rejetées en tête de voie : la requête HTTP par
// son contenu (generate_204 / gen_204, sondes Google ET constructeurs), la
// sonde HTTPS par son SNI — pas par adresse : les IP Google sont partagées
// avec fonts.gstatic.com & co du walled-garden. Après le vrai login (ticket),
// la voie est fermée, les sondes passent et la fenêtre se ferme normalement.
export const ANDROID_PROBE_TLS_HOSTS = [
  "www.google.com",
  "connectivitycheck.gstatic.com",
  "connectivitycheck.android.com",
  "clients3.google.com",
];
const ANDROID_PROBE_HTTP_CONTENT = "_204 HTTP/";

/** Règles (clé, valeur) qui font échouer les sondes Android dans la voie. */
function androidProbeRejects(): [string, string][][] {
  const reset: [string, string][] = [["action", "reject"], ["reject-with", "tcp-reset"]];
  return [
    [["protocol", "tcp"], ["dst-port", "80"], ["content", ANDROID_PROBE_HTTP_CONTENT], ...reset],
    ...ANDROID_PROBE_TLS_HOSTS.map((h): [string, string][] => [["protocol", "tcp"], ["dst-port", "443"], ["tls-host", h], ...reset]),
  ];
}

const FORWARD_TO = "1.1.1.1";

// REPRISE DANS CHROME (Android) : « Continuer quand même dans le navigateur »
// ouvre Chrome sur http://connectivitycheck.gstatic.com/generate_204. Dans la
// voie, tout HTTP (hors sondes iOS, walled-garden et routeur lui-même) part au
// VPS par le tunnel : nginx <hub>:18080 répond 302 vers /portal/resume?t=<IP
// tunnel du routeur>, qui rouvre la page de paiement du client — Chrome y
// ouvre l'app Wave/opérateur (voir src/lib/portal/lane-resume.ts).
export const LANE_RESUME_PORT = "18080";

/** Hub VPS du tunnel (10.66.0.1 wg / 10.67.0.1 OpenVPN) d'après les adresses du routeur. */
export function tunnelHub(addresses: string[]): string | null {
  for (const a of addresses) {
    const m = /^(10\.6[67]\.\d{1,3})\.\d{1,3}(\/\d+)?$/.exec(a.trim());
    if (m) return `${m[1]}.1`;
  }
  return null;
}

/** Nom du user hotspot de la voie, dérivé du MAC (sans « : »). */
export function paymentLaneUser(mac: string): string {
  return `pay-${mac.replace(/[^0-9a-f]/gi, "").toLowerCase()}`;
}

/**
 * Script RouterOS (CLI) installant la voie sur un routeur — idempotent : purge
 * par commentaire puis repose. `appAddresses` = adresses de safelinkhub.io
 * (app-ip-pin) pour que la page de confirmation reste joignable.
 */
export function paymentLaneScriptLines(appAddresses: string[], walledGardenList: string): string[] {
  const C = PAYMENT_LANE_COMMENT;
  return [
    `:do { /ip hotspot user profile add name="${PAYMENT_LANE_PROFILE}" address-list="${PAYMENT_LANE_LIST}" session-timeout=${PAYMENT_LANE_SESSION} keepalive-timeout=2m shared-users=1 add-mac-cookie=no } on-error={ /ip hotspot user profile set [find name="${PAYMENT_LANE_PROFILE}"] address-list="${PAYMENT_LANE_LIST}" session-timeout=${PAYMENT_LANE_SESSION} keepalive-timeout=2m shared-users=1 add-mac-cookie=no }`,
    `/ip dns static remove [find comment="${C}"]`,
    ...CONNECTIVITY_PROBE_HOSTS.map(
      (h) =>
        `/ip dns static add name="${h}" type=FWD forward-to=${FORWARD_TO} address-list="${PAYMENT_LANE_OK_LIST}" comment="${C}"`,
    ),
    `/ip firewall address-list remove [find comment="${C}"]`,
    ...[...appAddresses, ...APPLE_NETWORKS].map(
      (a) => `/ip firewall address-list add list="${PAYMENT_LANE_OK_LIST}" address=${a} comment="${C}"`,
    ),
    `/ip firewall filter remove [find comment="${C}"]`,
    // En TÊTE du forward (avant le masquage amont et le filtre de contenu) :
    // le dernier ajouté se place avant la première règle statique, donc on
    // ajoute dans l'ordre inverse de lecture.
    `/ip firewall filter add chain=forward src-address-list="${PAYMENT_LANE_LIST}" action=reject reject-with=icmp-network-unreachable comment="${C}" place-before=([find chain=forward dynamic=no]->0)`,
    `/ip firewall filter add chain=forward src-address-list="${PAYMENT_LANE_LIST}" dst-address-list="${PAYMENT_LANE_OK_LIST}" action=accept comment="${C}" place-before=([find chain=forward dynamic=no]->0)`,
    `/ip firewall filter add chain=forward src-address-list="${PAYMENT_LANE_LIST}" dst-address-list="${walledGardenList}" action=accept comment="${C}" place-before=([find chain=forward dynamic=no]->0)`,
    // Ajoutées en dernier → tout en tête : avant les accept (voir plus haut).
    ...androidProbeRejects().map(
      (rule) =>
        `/ip firewall filter add chain=forward src-address-list="${PAYMENT_LANE_LIST}" ${rule.map(([k, v]) => `${k}="${v}"`).join(" ")} comment="${C}" place-before=([find chain=forward dynamic=no]->0)`,
    ),
  ];
}

type Row = Record<string, string>;

async function removeByComment(client: RouterOSClient, path: string, timeoutMs: number) {
  const rows = await client
    .talk([`${path}/print`, `?comment=${PAYMENT_LANE_COMMENT}`], timeoutMs)
    .catch(() => [] as Row[]);
  for (const row of rows) {
    if (row[".id"]) await client.talk([`${path}/remove`, `=numbers=${row[".id"]}`], timeoutMs).catch(() => {});
  }
}

/** Supprime les cookies hotspot (MAC ou HTTP) d'un user de la voie : sans
 * cookie, un paiement abandonné ne reconnecte pas le téléphone en silence —
 * à la fin de la session (10 min) le portail revient. */
async function removeLaneCookies(client: RouterOSClient, user: string, timeoutMs: number) {
  const rows = await client
    .talk(["/ip/hotspot/cookie/print", `?user=${user}`], timeoutMs)
    .catch(() => [] as Row[]);
  for (const row of rows) {
    if (row[".id"]) await client.talk(["/ip/hotspot/cookie/remove", `=numbers=${row[".id"]}`], timeoutMs).catch(() => {});
  }
}

/**
 * Installe/actualise la voie par l'API (idempotent : purge par commentaire puis
 * repose). Ne fait RIEN sur un routeur sans hotspot ni sur RouterOS 6 (les
 * entrées DNS FWD qui nourrissent les listes n'y existent pas). Renvoie ce qui
 * a été fait, pour les journaux.
 */
export async function ensurePaymentLane(
  client: RouterOSClient,
  appAddresses: readonly string[],
  walledGardenList: string,
  timeoutMs = 15000,
): Promise<"installed" | "skipped-v6" | "skipped-no-hotspot"> {
  const [resource] = await client.talk(["/system/resource/print"], timeoutMs).catch(() => [] as Row[]);
  if (!/^7\./.test(resource?.version ?? "")) return "skipped-v6";
  const hotspots = await client.talk(["/ip/hotspot/print"], timeoutMs).catch(() => [] as Row[]);
  if (hotspots.length === 0) return "skipped-no-hotspot";

  const profileProps = [
    `=address-list=${PAYMENT_LANE_LIST}`,
    `=session-timeout=${PAYMENT_LANE_SESSION}`,
    "=keepalive-timeout=2m",
    "=shared-users=1",
    // Surtout PAS de mac-cookie-timeout : RouterOS réactive add-mac-cookie
    // dès qu'on le définit (constaté sur RUE-NICOLAS, 7.23.1).
    "=add-mac-cookie=no",
  ];
  const [profile] = await client
    .talk(["/ip/hotspot/user/profile/print", `?name=${PAYMENT_LANE_PROFILE}`], timeoutMs)
    .catch(() => [] as Row[]);
  if (profile?.[".id"]) {
    await client.talk(["/ip/hotspot/user/profile/set", `=.id=${profile[".id"]}`, ...profileProps], timeoutMs);
  } else {
    await client.talk(["/ip/hotspot/user/profile/add", `=name=${PAYMENT_LANE_PROFILE}`, ...profileProps], timeoutMs);
  }

  // Nettoyage des voies déjà ouvertes : cookies laissés par une version
  // antérieure (réparation du login par MAC qui forçait add-mac-cookie=yes).
  const laneUsers = await client
    .talk(["/ip/hotspot/user/print", `?comment=${PAYMENT_LANE_COMMENT}`], timeoutMs)
    .catch(() => [] as Row[]);
  for (const u of laneUsers) {
    if (u.name) await removeLaneCookies(client, u.name, timeoutMs);
  }

  await removeByComment(client, "/ip/dns/static", timeoutMs);
  for (const host of CONNECTIVITY_PROBE_HOSTS) {
    await client.talk(
      [
        "/ip/dns/static/add",
        `=name=${host}`,
        "=type=FWD",
        `=forward-to=${FORWARD_TO}`,
        `=address-list=${PAYMENT_LANE_OK_LIST}`,
        `=comment=${PAYMENT_LANE_COMMENT}`,
      ],
      timeoutMs,
    );
  }

  await removeByComment(client, "/ip/firewall/address-list", timeoutMs);
  for (const address of [...appAddresses, ...APPLE_NETWORKS]) {
    await client.talk(
      [
        "/ip/firewall/address-list/add",
        `=list=${PAYMENT_LANE_OK_LIST}`,
        `=address=${address}`,
        `=comment=${PAYMENT_LANE_COMMENT}`,
      ],
      timeoutMs,
    );
  }

  // Pare-feu : chaque règle est posée AVANT la première règle forward
  // statique du moment ; en ajoutant reject, les accept puis les rejets de
  // sondes Android, on obtient [rejets sondes Android, accept walled-garden,
  // accept sondes iOS, reject, …règles existantes].
  await removeByComment(client, "/ip/firewall/filter", timeoutMs);
  const rules: string[][] = [
    ["=action=reject", "=reject-with=icmp-network-unreachable"],
    [`=dst-address-list=${PAYMENT_LANE_OK_LIST}`, "=action=accept"],
    [`=dst-address-list=${walledGardenList}`, "=action=accept"],
    ...androidProbeRejects().map((rule) => rule.map(([k, v]) => `=${k}=${v}`)),
  ];
  for (const rule of rules) {
    // « ?dynamic=false » ne matche rien par l'API : filtre côté serveur.
    const rows = await client
      .talk(["/ip/firewall/filter/print", "?chain=forward"], timeoutMs)
      .catch(() => [] as Row[]);
    const first = rows.find((r) => r.dynamic !== "true");
    await client.talk(
      [
        "/ip/firewall/filter/add",
        "=chain=forward",
        `=src-address-list=${PAYMENT_LANE_LIST}`,
        ...rule,
        `=comment=${PAYMENT_LANE_COMMENT}`,
        ...(first?.[".id"] ? [`=place-before=${first[".id"]}`] : []),
      ],
      timeoutMs,
    );
  }
  await ensureLaneResume(client, walledGardenList, timeoutMs);
  return "installed";
}

/** NAT de la reprise dans Chrome (voir LANE_RESUME_PORT). Sans tunnel : rien. */
async function ensureLaneResume(client: RouterOSClient, walledGardenList: string, timeoutMs: number) {
  await removeByComment(client, "/ip/firewall/nat", timeoutMs);
  const addrs = await client.talk(["/ip/address/print"], timeoutMs).catch(() => [] as Row[]);
  const hub = tunnelHub(addrs.map((a) => a.address ?? ""));
  if (!hub) return;
  await client
    .talk(
      ["/ip/firewall/address-list/add", `=list=${PAYMENT_LANE_OK_LIST}`, `=address=${hub}`, `=comment=${PAYMENT_LANE_COMMENT}`],
      timeoutMs,
    )
    .catch((err: unknown) => {
      // Hub déjà dans la liste : sans gravité. Avant, l'erreur sautait les
      // règles NAT ci-dessous (HSPT-KANI, « entry already exists », 07/12).
      if (!/already exists/i.test(err instanceof Error ? err.message : "")) throw err;
    });
  const http = [`=src-address-list=${PAYMENT_LANE_LIST}`, "=protocol=tcp", "=dst-port=80"];
  // Chaque règle passe AVANT la première statique de sa chaîne : ajoutées
  // dans l'ordre inverse → [accept sondes iOS, accept walled-garden, dst-nat].
  const rules: [string, string[]][] = [
    ["srcnat", [`=src-address-list=${PAYMENT_LANE_LIST}`, "=protocol=tcp", `=dst-address=${hub}`, `=dst-port=${LANE_RESUME_PORT}`, "=action=masquerade"]],
    ["dstnat", [...http, "=dst-address-type=!local", "=action=dst-nat", `=to-addresses=${hub}`, `=to-ports=${LANE_RESUME_PORT}`]],
    ["dstnat", [...http, `=dst-address-list=${walledGardenList}`, "=action=accept"]],
    ["dstnat", [...http, `=dst-address-list=${PAYMENT_LANE_OK_LIST}`, "=action=accept"]],
  ];
  for (const [chain, props] of rules) {
    const rows = await client.talk(["/ip/firewall/nat/print", `?chain=${chain}`], timeoutMs).catch(() => [] as Row[]);
    const first = rows.find((r) => r.dynamic !== "true");
    await client.talk(
      [
        "/ip/firewall/nat/add",
        `=chain=${chain}`,
        ...props,
        `=comment=${PAYMENT_LANE_COMMENT}`,
        ...(first?.[".id"] ? [`=place-before=${first[".id"]}`] : []),
      ],
      timeoutMs,
    );
  }
}

/** Le routeur porte-t-il la voie (profil présent) ? */
export async function hasPaymentLane(client: RouterOSClient, timeoutMs = 4000): Promise<boolean> {
  const rows = await client
    .talk(["/ip/hotspot/user/profile/print", `?name=${PAYMENT_LANE_PROFILE}`], timeoutMs)
    .catch(() => [] as Record<string, string>[]);
  return rows.length > 0;
}

/**
 * Ouvre la voie pour un appareil : user `pay-<mac>` (recréé) + login par l'API
 * sur l'IP que le hotspot connaît pour ce MAC. false si le routeur n'a pas la
 * voie ou si l'appareil n'est pas (encore) dans la table des hôtes.
 */
export async function openPaymentLane(
  client: RouterOSClient,
  mac: string,
  timeoutMs = 4000,
): Promise<boolean> {
  if (!(await hasPaymentLane(client, timeoutMs))) return false;
  const user = paymentLaneUser(mac);
  // Idempotent et sans coupure : deux ouvertures peuvent se croiser (page qui
  // prépare Wave + tap). On ne déconnecte JAMAIS une voie déjà active — la
  // couper pendant que Chrome charge Wave faisait échouer le paiement
  // (« already have user… », « IP … already logged in », RUE-NICOLAS 12/10).
  const active = await client
    .talk(["/ip/hotspot/active/print", `?user=${user}`], timeoutMs)
    .catch(() => [] as Row[]);
  if (active.length > 0) return true;

  const [existing] = await client
    .talk(["/ip/hotspot/user/print", `?name=${user}`], timeoutMs)
    .catch(() => [] as Row[]);
  if (existing?.[".id"]) {
    // Ré-ouverture : on remet le crédit de 10 min à zéro.
    await client
      .talk(["/ip/hotspot/user/reset-counters", `=numbers=${existing[".id"]}`], timeoutMs)
      .catch(() => {});
  } else {
    await client
      .talk(
        [
          "/ip/hotspot/user/add",
          `=name=${user}`,
          `=password=${user}`,
          `=profile=${PAYMENT_LANE_PROFILE}`,
          // Crédit de 10 min au total : un user abandonné ne rouvre plus rien.
          `=limit-uptime=${PAYMENT_LANE_SESSION}`,
          `=comment=${PAYMENT_LANE_COMMENT}`,
        ],
        timeoutMs,
      )
      .catch((err: unknown) => {
        // Créé entre-temps par une ouverture concurrente : sans gravité.
        if (!/already have user/i.test(err instanceof Error ? err.message : "")) throw err;
      });
  }
  const hosts = await client
    .talk(["/ip/hotspot/host/print", `?mac-address=${mac}`], timeoutMs)
    .catch(() => [] as Row[]);
  const ip = hosts[0]?.["address"];
  if (!ip) return false;
  try {
    await client.talk(
      ["/ip/hotspot/active/login", `=user=${user}`, `=password=${user}`, `=ip=${ip}`, `=mac-address=${mac}`],
      timeoutMs,
    );
  } catch (err) {
    // Déjà connecté (ouverture concurrente) : la voie est ouverte.
    if (!/already logged in/i.test(err instanceof Error ? err.message : "")) throw err;
  }
  // Ceinture : aucun cookie ne doit survivre à la session de paiement.
  await removeLaneCookies(client, user, timeoutMs);
  return true;
}

/** Ferme la voie d'un appareil (session active + user). Silencieuse. */
export async function closePaymentLane(
  client: RouterOSClient,
  mac: string,
  timeoutMs = 4000,
): Promise<void> {
  const user = paymentLaneUser(mac);
  await removeLaneCookies(client, user, timeoutMs);
  for (const path of ["/ip/hotspot/active", "/ip/hotspot/user"]) {
    const key = path.endsWith("active") ? "user" : "name";
    const rows = await client
      .talk([`${path}/print`, `?${key}=${user}`], timeoutMs)
      .catch(() => [] as Record<string, string>[]);
    for (const row of rows) {
      if (row[".id"]) await client.talk([`${path}/remove`, `=numbers=${row[".id"]}`], timeoutMs).catch(() => {});
    }
  }
}
