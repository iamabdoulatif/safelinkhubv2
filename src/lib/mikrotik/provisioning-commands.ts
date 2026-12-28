/**
 * Fragments de commandes RouterOS partagés par les scripts d'ajout / de
 * remplacement de routeur (la commande copier-coller de `addRouter` et de
 * `buildReplacementInstallCommand`). Isolés ici pour rester identiques et
 * testables des deux côtés.
 */

import { findMikrotikModel } from "./device-catalog";

/**
 * Active TOUTES les radios WiFi de la carte, de façon COMPATIBLE RouterOS 7.9
 * → 7.23.x.
 *
 * Le chemin du menu WiFi change selon la version et le pilote :
 *   - `/interface/wifi`       — RouterOS 7.13+ (paquet « wifi » des cartes ax) ;
 *   - `/interface/wifiwave2`  — RouterOS 7.9 → 7.12 sur les cartes ax (l'ancien
 *                               nom du même paquet, avant son renommage) ;
 *   - `/interface/wireless`   — pilote hérité des cartes non-ax (hAP ac², etc.),
 *                               toutes versions.
 *
 * Piège : un chemin de menu INEXISTANT échoue au moment du **parse** de la
 * ligne — pas à l'exécution. Or la commande d'ajout est une seule ligne dont
 * les commandes sont séparées par `;` : si l'un des menus WiFi n'existe pas sur
 * la carte/version, TOUTE la ligne échoue au parse (emportant l'installation
 * critique du VPN avec elle), et `:do … on-error` ne peut PAS rattraper une
 * erreur de parse. La parade — déjà employée dans install-vpn.rsc pour
 * veth/container — est de construire chaque variante en CHAÎNE puis de la
 * `[:parse]` au RUNTIME dans un `:do {} on-error={}` : un échec de `:parse` à
 * l'exécution EST rattrapable. Résultat : seule la variante qui existe sur
 * cette carte s'exécute, les deux autres sont ignorées silencieusement.
 *
 * (`$c` n'est PAS une interpolation de gabarit JS — le `$` n'est spécial que
 * suivi de `{` — c'est bien la variable RouterOS qui exécute le script parsé.)
 */
export const WIFI_ENABLE_ANY_VERSION =
  ':do {:local c [:parse "/interface/wifi/set [find] disabled=no"]; $c} on-error={}; ' +
  ':do {:local c [:parse "/interface/wifiwave2/set [find] disabled=no"]; $c} on-error={}; ' +
  ':do {:local c [:parse "/interface/wireless/set [find] disabled=no"]; $c} on-error={}';

/**
 * Ouvre le device-mode d'un MikroTik neuf (sinon RouterOS refuse hotspot,
 * fetch et conteneurs). À confirmer physiquement dans les 10 minutes.
 */
export const DEVICE_MODE_UNLOCK_COMMAND =
  "/system/device-mode/update mode=advanced container=yes hotspot=yes scheduler=yes fetch=yes activation-timeout=10m";

/**
 * Installation au téléphone : un SEUL texte à coller dans le champ Source d'un
 * script RouterOS. (Le Terminal WebFig ne sait pas coller sur Android ni
 * iPhone ; un champ de formulaire, si.)
 *
 * Routeur bridé (device-mode d'usine) : le script demande l'ouverture, que l'on
 * confirme en coupant le courant, et le client DHCP le relance au rallumage,
 * dès que la box a donné une adresse. Le planificateur ne peut pas s'en
 * charger : il est interdit tant que le routeur est bridé.
 *
 * Un RouterOS trop ancien pour ce device-mode refuse la demande : on installe
 * alors directement (`:parse`, pour que le refus soit rattrapable).
 *
 * Routeur sans configuration d'usine (aucun client DHCP) : on en pose un sur
 * le port WAN, ether1 repéré par son nom d'usine (il peut déjà être renommé),
 * sinon pas d'internet, pas d'installation, et pas de reprise après coupure.
 *
 * Box qui ne donne pas de DNS : au bout de trois essais on pose un DNS public
 * (celui que l'auto-setup pose de toute façon). Toujours rien après l'attente :
 * (en temps réel, un essai pouvant durer 10 s) on le dit et on s'arrête, au lieu du « resolving error » nu de /tool fetch.
 */
/** Chaîne RouterOS entre guillemets : `\`, `"`, `$` et `?` (aide du terminal) échappés, retours à la ligne en \r\n. */
const rosQuoted = (s: string) => `"${s.replace(/[\\"$?]/g, (c) => `\\${c}`).replace(/\r/g, "\\r").replace(/\n/g, "\\n")}"`;

/**
 * Installation à l'ordinateur : la MÊME logique que le téléphone, pour New
 * Terminal. Elle range le script sur le routeur puis le lance : un routeur neuf
 * demande sa coupure de courant et le client DHCP le relance au rallumage.
 *
 * Des lignes COURTES, jamais une seule de 2 000 caractères : coupée en route
 * (vu sous WinBox 3, arrêt net sur « wifiwave2 »), elle laissait le terminal
 * attendre un guillemet. La dernière ligne compte les caractères reçus : un
 * collage incomplet n'enregistre et ne lance rien.
 */
export function terminalInstallCommand(command: string): string {
  // \r\n comptés ici comme sur le routeur.
  const source = phoneInstallScript(command).replace(/\r?\n/g, "\r\n");
  const chunks = source.match(/[\s\S]{1,120}/g) ?? [];
  return [
    ':global slh ""',
    ...chunks.map((c) => `:set slh ($slh . ${rosQuoted(c)})`),
    `:if ([:len $slh] = ${source.length}) do={ /system/script/remove [find name="safelinkhub-install"]; /system/script/add name="safelinkhub-install" source=$slh; /system/script/run [find name="safelinkhub-install"] } else={ :put "SafeLinkHub : collage incomplet, rien n'a ete installe. Recollez la commande." }`,
    "",
  ].join("\n");
}

/** Nom de volume ext4 (16 caractères au plus) tiré du nom de la zone Wi-Fi. */
export function diskLabelFor(zoneName?: string): string {
  const label = (zoneName ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16);
  return label || "SAFELINKHUB";
}

/** Aucun effacement ici : l'accord se donne à l'auto-setup, seul endroit qui formate une clé. */
export function phoneInstallScript(command: string): string {
  return `# SafeLinkHub
:if ([:len [/ip/dhcp-client/find]] = 0) do={
  :local w [/interface/ethernet/find where default-name="ether1"]
  :if ([:len $w] > 0) do={ /ip/dhcp-client/add interface=[/interface/ethernet/get ($w->0) name] use-peer-dns=yes add-default-route=yes comment="SafeLinkHub WAN" }
}
:local locked false
:foreach f in={"fetch";"hotspot";"scheduler";"container"} do={
  :do { :if (![/system/device-mode/get value-name=$f]) do={ :set locked true } } on-error={}
}
:if ($locked) do={
  /ip/dhcp-client/set [find] script=":if (\\$bound=1 && [/system/device-mode/get fetch]) do={ :local s [/system/script/find where source~\\"^# SafeLinkHub\\"]; /system/script/run (\\$s->([:len \\$s]-1)) }"
  :delay 3s
  :do { :local u [:parse "${DEVICE_MODE_UNLOCK_COMMAND}"]; $u } on-error={ :set locked false }
}
:if (!$locked) do={
  /ip/dhcp-client/set [find] script=""
  :local n 0
  :local ok false
  :local t0 [/system/resource/get uptime]
  :while (!$ok && ([/system/resource/get uptime] - $t0) < 3m) do={
    :do { :resolve "safelinkhub.io"; :set ok true } on-error={
      :set n ($n + 1)
      :if ($n = 1) do={ :put "SafeLinkHub : attente d'internet, 3 minutes au plus..." }
      :if ($n = 3) do={ /ip/dns/set servers=208.67.222.222,8.8.8.8 }
      :delay 5s
    }
  }
  :if ($ok) do={
    ${command}
  } else={
    :local m "SafeLinkHub : pas d'internet sur ce routeur, rien n'a ete installe. Branchez le cable de la box sur le port 1, puis relancez le script."
    :log error $m
    :put $m
  }
}`;
}

/**
 * Note écrite, avant de lancer la commande, sur la clé USB / carte microSD :
 * la commande n'y touche pas. Selon le modèle lu sur l'étiquette quand il est
 * connu du catalogue : clé nécessaire, inutile, ou cas général.
 */
export function removableMediaNotice(model?: string | null): string {
  const known = findMikrotikModel(model);
  const name = known?.boardName ?? model?.trim();
  if (known?.noUsbPort) {
    return `${name} : ce modèle n'a pas de port USB, aucune clé à prévoir. MikHmon s'installe sur la mémoire interne.`;
  }
  const base =
    "Cette commande n'efface rien. Si la clé n'est pas en ext4, l'auto-setup vous demandera votre accord avant de l'effacer.";
  if (known?.requiresUsbForContainer) {
    return `${name} : une clé USB (8 Go ou plus) est nécessaire pour MikHmon. Insérez-la AVANT de lancer la commande. ${base}`;
  }
  if (known?.hasLargeOnboardStorage || known?.hasEmmcStorage) {
    return `${name} : aucune clé nécessaire, MikHmon s'installe sur la mémoire interne. ${base}`;
  }
  return name ? `${name} : ${base}` : `${base} Pas de port USB sur votre modèle (hAP ax lite, hAP ax²…) : passez, aucune clé n'est à prévoir.`;
}
