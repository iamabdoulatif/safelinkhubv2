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
 */
/** Chaîne RouterOS entre guillemets : `\`, `"`, `$` et `?` (aide du terminal) échappés, retours à la ligne en \r\n. */
const rosQuoted = (s: string) => `"${s.replace(/[\\"$?]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\r\\n")}"`;

/**
 * Installation à l'ordinateur : la MÊME logique que le téléphone, en une ligne
 * pour New Terminal. Elle range le script sur le routeur puis le lance : un
 * routeur neuf demande sa coupure de courant et le client DHCP le relance au
 * rallumage, sans agent local ni étape préalable.
 */
export function terminalInstallCommand(command: string, zoneName?: string): string {
  return `/system/script/remove [find name="safelinkhub-install"]; /system/script/add name="safelinkhub-install" source=${rosQuoted(phoneInstallScript(command, zoneName))}; /system/script/run [find name="safelinkhub-install"]`;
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

/**
 * Clé USB ou carte microSD : formatée en ext4, au nom de la zone, AVANT tout le
 * reste (MikHmon s'y installe ensuite). Avertissement écrit avec le modèle
 * détecté (`:put` au terminal, `:log warning` au journal pour le téléphone),
 * puis 15 s pour retirer le support. Une clé DÉJÀ en ext4 n'est jamais
 * reformatée : une réinstallation ne doit pas effacer les données de MikHmon.
 * RouterOS nomme le système de fichiers `fs` (7.19) ou `file-system`, et la
 * commande `/disk/format` (7.25) ou `/disk/format-drive` (versions plus
 * anciennes) : un nom inconnu dans un :do est rattrapé, d'où les deux essais.
 */
function removableDiskScript(label: string): string {
  return `:local slhm ""
:do { :set slhm [/system/routerboard/get model] } on-error={}
:if ([:len $slhm] = 0) do={ :do { :set slhm [/system/resource/get board-name] } on-error={ :set slhm "ce MikroTik" } }
:local slhd [/disk/find where slot~"^(usb[0-9]|sd[0-9]|microSD)"]
:if ([:len $slhd] = 0) do={
  :put "SafeLinkHub : aucune cle USB ni carte microSD sur $slhm. Si ce modele a un port, inserez-en une avant l'auto-setup : elle sera formatee (ext4) pour MikHmon."
} else={
  :local d ($slhd->0)
  :local s [/disk/get $d slot]
  :local fs ""
  :do { :set fs [/disk/get $d fs] } on-error={}
  :if ($fs = "") do={ :do { :set fs [/disk/get $d file-system] } on-error={} }
  :if ($fs = "ext4") do={
    :put "SafeLinkHub : $s deja en ext4 sur $slhm, gardee telle quelle (rien n'est efface)."
  } else={
    :put "ATTENTION : $slhm, le support $s va etre FORMATE (ext4, nom ${label}) dans 15 s. Tout son contenu sera efface. Retirez-le maintenant pour le garder."
    :log warning "SafeLinkHub : formatage de $s (ext4, ${label}) sur $slhm"
    :delay 15s
    :if ([:len [/disk/find where slot=$s]] > 0) do={
      :local ok false
      :do { /disk/format $d file-system=ext4 label="${label}"; :set ok true } on-error={}
      :if (!$ok) do={ :do { /disk/format-drive $d file-system=ext4 label="${label}"; :set ok true } on-error={} }
      :if ($ok) do={ :put "SafeLinkHub : $s formate (ext4, ${label})." } else={ :put "SafeLinkHub : formatage de $s impossible, l'auto-setup reessaiera." }
    } else={ :put "SafeLinkHub : support retire, rien n'a ete formate." }
  }
}`;
}

export function phoneInstallScript(command: string, zoneName?: string): string {
  return `# SafeLinkHub
${removableDiskScript(diskLabelFor(zoneName))}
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
  :while ($n < 60) do={ :do { :resolve "safelinkhub.io"; :set n 60 } on-error={ :set n ($n + 1); :delay 5s } }
  ${command}
}`;
}

/**
 * Avertissement écrit, avant de lancer la commande, sur la clé USB / carte
 * microSD qu'elle formate. Selon le modèle lu sur l'étiquette quand il est
 * connu du catalogue : clé nécessaire, inutile, ou cas général.
 */
export function removableMediaNotice(model?: string | null): string {
  const known = findMikrotikModel(model);
  const name = known?.boardName ?? model?.trim();
  const base =
    "La commande FORMATE la clé USB ou la carte microSD insérée (ext4, au nom de la zone) : tout son contenu est effacé. Retirez-la si elle contient des fichiers. Une clé déjà en ext4 est gardée telle quelle.";
  if (known?.requiresUsbForContainer) {
    return `${name} : une clé USB (8 Go ou plus) est nécessaire pour MikHmon. Insérez-la AVANT de lancer la commande. ${base}`;
  }
  if (known?.hasLargeOnboardStorage || known?.hasEmmcStorage) {
    return `${name} : aucune clé nécessaire, MikHmon s'installe sur la mémoire interne. ${base}`;
  }
  return name ? `${name} : ${base}` : base;
}
