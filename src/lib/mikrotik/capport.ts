// Captive Portal API (RFC 8908 + option DHCP 114) : sur Android 12+ récent, la
// fenêtre Wi-Fi s'ouvre en onglet Chrome (Custom Tabs) au lieu de la WebView —
// seul endroit où les apps Wave / MoMo / Max it s'ouvrent au tap. Pilote
// HSPT-MOSQUEE-ADJA le 07/12/2026.
//
// Le serveur (nginx du VPS, hors dépôt : /etc/nginx/conf.d/slh-capport.conf)
// écoute sur le hub du tunnel (10.66.0.1 / 10.67.0.1) et répond selon le PORT ;
// c'est le ROUTEUR qui classe le client (l'API ne voit que l'IP du routeur) :
//   18445 voie de paiement (slh-paiement) · 18443 non connecté · 18444 connecté.
// Un `captive:true` envoyé à un client connecté le couperait : l'état se lit
// côté routeur, jamais côté serveur.

export const CAPPORT_COMMENT = "slh-capport";
export const CAPPORT_HOST = "capport.safelinkhub.io";
export const CAPPORT_API = `https://${CAPPORT_HOST}/api`;
export const CAPPORT_OPTION = "slh-capport";

/** Hub du tunnel joignable par le routeur (où nginx sert l'API), d'après son IP de tunnel. */
export function capportHub(tunnelIp: string | null | undefined): string | null {
  const m = /^10\.(66|67)\.\d{1,3}\.\d{1,3}$/.exec((tunnelIp ?? "").trim());
  return m ? `10.${m[1]}.0.1` : null;
}

export type CapportNetwork = { id: string; address: string; dhcpOption: string };
export type CapportTagged = { path: string; id: string };

/**
 * Adresse que les téléphones joignent (DNS de l'API). Le hub, sauf s'il tombe
 * DANS un réseau du hotspot (MAMBA-WIFI : 10.0.0.0/8 contient 10.66.0.1) : les
 * clients le croiraient sur le lien local et l'appelleraient par ARP, sans
 * passer par le routeur. On annonce alors une adresse hors réseau, que le
 * routeur redirige vers le hub.
 */
export const CAPPORT_FRONT_FALLBACK = "172.31.255.253";

function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  return m ? m.slice(1, 5).reduce((acc, o) => (acc << 8) | Number(o), 0) >>> 0 : null;
}

/** `ip` est-elle dans `cidr` (ex. 10.66.0.1 dans 10.0.0.0/8) ? */
export function cidrContains(cidr: string, ip: string): boolean {
  const [net, b] = cidr.split("/");
  const bits = Number(b);
  const n = ipToInt(net ?? "");
  const x = ipToInt(ip);
  if (n === null || x === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((n & mask) >>> 0) === ((x & mask) >>> 0);
}

export function capportFront(hub: string, networks: { address: string }[]): string {
  return networks.some((n) => cidrContains(n.address, hub)) ? CAPPORT_FRONT_FALLBACK : hub;
}

export type CapportState = {
  hub: string;
  /** Option DHCP 114 déjà déclarée (son .id), sinon null. */
  optionId: string | null;
  /** Réseaux DHCP du HOTSPOT seulement : un LAN d'admin ne doit jamais recevoir l'option. */
  networks: CapportNetwork[];
  /** Entrées NAT / DNS / walled-garden marquées slh-capport. */
  tagged: CapportTagged[];
};

export type CapportStep = { label: string; words: string[] };

const optionsOf = (n: CapportNetwork) =>
  n.dhcpOption.split(",").map((o) => o.trim()).filter(Boolean);

/** Actif = option posée sur tous les réseaux du hotspot + les entrées en place (6 pour le pilote, 7 depuis). */
export function capportActive(s: CapportState): boolean {
  return (
    Boolean(s.optionId) &&
    s.networks.length > 0 &&
    s.networks.every((n) => optionsOf(n).includes(CAPPORT_OPTION)) &&
    s.tagged.length >= 6
  );
}

const removeTagged = (s: CapportState): CapportStep[] =>
  s.tagged.map((t) => ({ label: `Retrait ${t.path} ${t.id}`, words: [`${t.path}/remove`, `=.id=${t.id}`] }));

/**
 * Pose (idempotente) : les entrées NAT/DNS/walled-garden sont retirées puis
 * reposées dans l'ORDRE (la voie de paiement avant « non connecté » avant le
 * cas général) ; l'option et les réseaux ne sont touchés que s'il le faut.
 */
export function buildCapportEnablePlan(s: CapportState): CapportStep[] {
  const c = `=comment=${CAPPORT_COMMENT}`;
  const hub = s.hub;
  const front = capportFront(hub, s.networks);
  const steps: CapportStep[] = removeTagged(s);
  if (!s.optionId) {
    steps.push({
      label: "Option DHCP 114 (adresse de l'API)",
      words: ["/ip/dhcp-server/option/add", `=name=${CAPPORT_OPTION}`, "=code=114", `=value='${CAPPORT_API}'`, c],
    });
  }
  for (const n of s.networks) {
    const opts = optionsOf(n);
    if (opts.includes(CAPPORT_OPTION)) continue;
    steps.push({
      label: `Option 114 sur le réseau ${n.address}`,
      words: ["/ip/dhcp-server/network/set", `=.id=${n.id}`, `=dhcp-option=${[...opts, CAPPORT_OPTION].join(",")}`],
    });
  }
  const nat = (port: number, extra: string[], label: string): CapportStep => ({
    label,
    words: [
      "/ip/firewall/nat/add", "=chain=dstnat", "=action=dst-nat", `=to-addresses=${hub}`, `=to-ports=${port}`,
      "=protocol=tcp", `=dst-address=${front}`, "=dst-port=443", ...extra, c,
    ],
  });
  steps.push(
    {
      label: `DNS ${CAPPORT_HOST} → ${front}`,
      words: ["/ip/dns/static/add", `=name=${CAPPORT_HOST}`, "=type=A", `=address=${front}`, "=ttl=1m", c],
    },
    nat(18445, ["=src-address-list=slh-paiement"], "Voie de paiement → 18445"),
    nat(18443, ["=hotspot=!auth"], "Client non connecté → 18443"),
    nat(18444, [], "Client connecté → 18444"),
    {
      label: "Masquerade vers l'API",
      words: [
        "/ip/firewall/nat/add", "=chain=srcnat", "=action=masquerade", "=protocol=tcp",
        `=dst-address=${hub}`, "=dst-port=18443-18445", c,
      ],
    },
    // Deux exceptions : avant NAT (front:443), sinon un hotspot en login HTTPS
    // redirige le 443 du non-connecté vers sa propre page (HSPT-KANI) ; après
    // NAT (hub:18443) pour le filtre du hotspot.
    {
      label: "Walled-garden : API joignable avant connexion (443)",
      words: ["/ip/hotspot/walled-garden/ip/add", `=dst-address=${front}`, "=protocol=tcp", "=dst-port=443", "=action=accept", c],
    },
    {
      label: "Walled-garden : API joignable avant connexion (18443)",
      words: ["/ip/hotspot/walled-garden/ip/add", `=dst-address=${hub}`, "=protocol=tcp", "=dst-port=18443", "=action=accept", c],
    },
  );
  return steps;
}

/** Retrait complet : l'option quitte les réseaux, puis tout ce qui porte slh-capport. */
export function buildCapportDisablePlan(s: CapportState): CapportStep[] {
  const steps: CapportStep[] = [];
  for (const n of s.networks) {
    const opts = optionsOf(n);
    if (!opts.includes(CAPPORT_OPTION)) continue;
    steps.push({
      label: `Option 114 retirée du réseau ${n.address}`,
      words: ["/ip/dhcp-server/network/set", `=.id=${n.id}`, `=dhcp-option=${opts.filter((o) => o !== CAPPORT_OPTION).join(",")}`],
    });
  }
  steps.push(...removeTagged(s));
  if (s.optionId) {
    steps.push({ label: "Option DHCP 114 supprimée", words: ["/ip/dhcp-server/option/remove", `=.id=${s.optionId}`] });
  }
  return steps;
}

/** `10.0.0.1/19` → `10.0.0.0/19` (adresse réseau d'une interface). */
export function networkOf(cidr: string): string | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr.trim());
  if (!m) return null;
  const bits = Number(m[5]);
  if (bits > 32) return null;
  const ip = m.slice(1, 5).reduce((acc, o) => (acc << 8) | Number(o), 0) >>> 0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  const net = (ip & mask) >>> 0;
  return `${[24, 16, 8, 0].map((s) => (net >>> s) & 255).join(".")}/${bits}`;
}
