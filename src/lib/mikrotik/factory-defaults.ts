/**
 * Balayage de la configuration d'usine MikroTik (tout ce qui porte le
 * commentaire `defconf`) pendant l'auto-setup : il ne reste que ce que
 * l'auto-setup pose.
 *
 * Deux temps, parce que l'ordre compte :
 *  - réseau (étape « network », APRÈS le déplacement des ports, AVANT la
 *    lecture des listes WAN/LAN) : serveur DHCP, réseau, pool, DNS router.lan,
 *    192.168.88.1, membres de listes, ports et bridge d'usine ;
 *  - pare-feu (étape « firewall », juste avant la mascarade) : règles IPv4
 *    d'usine. Plus tôt, un échec entre les deux étapes laisserait le réseau
 *    sans NAT.
 *
 * Jamais supprimés : le client DHCP du WAN (le tunnel en dépend) et les listes
 * WAN/LAN (l'auto-setup s'en sert) — ils perdent juste l'étiquette d'usine.
 * Idempotent : un second passage ne trouve plus rien.
 */
import type { RouterOSClient } from "./client";

type Talker = Pick<RouterOSClient, "talk">;
type Row = Record<string, string>;

const isDefconf = (r: Row) => (r.comment ?? "").startsWith("defconf") && r.dynamic !== "true";

async function list(c: Talker, menu: string): Promise<Row[]> {
  return c.talk([`${menu}/print`]).catch(() => []);
}

async function removeRows(c: Talker, menu: string, rows: Row[], log: string[], label: string) {
  const ids = rows.map((r) => r[".id"]).filter(Boolean);
  if (ids.length === 0) return;
  try {
    await c.talk([`${menu}/remove`, `=numbers=${ids.join(",")}`]);
    log.push(`OK: usine — ${label} supprimé (${ids.length})`);
  } catch (err) {
    log.push(`FAIL (usine — ${label}): ${err instanceof Error ? err.message : "error"}`);
  }
}

async function recomment(c: Talker, menu: string, rows: Row[], comment: string, log: string[], label: string) {
  for (const r of rows) {
    await c
      .talk([`${menu}/set`, `=numbers=${r[".id"]}`, `=comment=${comment}`])
      .then(() => log.push(`OK: usine — ${label} gardé (${comment})`))
      .catch(() => {});
  }
}

export async function sweepFactoryNetwork(c: Talker, keepBridge: string, log: string[]) {
  const servers = await list(c, "/ip/dhcp-server");
  const factoryServers = servers.filter((r) => r.name === "defconf");
  await removeRows(c, "/ip/dhcp-server", factoryServers, log, "serveur DHCP");
  await removeRows(c, "/ip/dhcp-server/network", (await list(c, "/ip/dhcp-server/network")).filter(isDefconf), log, "réseau DHCP");
  // Le pool d'usine n'a pas de commentaire : on le reconnaît à son nom, et
  // seulement s'il ne sert plus à aucun serveur restant.
  const poolInUse = servers.some((r) => r.name !== "defconf" && r["address-pool"] === "default-dhcp");
  if (!poolInUse) {
    await removeRows(c, "/ip/pool", (await list(c, "/ip/pool")).filter((r) => r.name === "default-dhcp"), log, "pool default-dhcp");
  }
  await removeRows(c, "/ip/dns/static", (await list(c, "/ip/dns/static")).filter(isDefconf), log, "DNS router.lan");
  await removeRows(c, "/ip/address", (await list(c, "/ip/address")).filter(isDefconf), log, "adresse 192.168.88.1");
  await removeRows(c, "/interface/list/member", (await list(c, "/interface/list/member")).filter(isDefconf), log, "membres de liste");
  await removeRows(
    c,
    "/interface/bridge/port",
    (await list(c, "/interface/bridge/port")).filter((r) => isDefconf(r) && r.bridge !== keepBridge),
    log,
    "ports du bridge",
  );
  await removeRows(
    c,
    "/interface/bridge",
    (await list(c, "/interface/bridge")).filter((r) => isDefconf(r) && r.name !== keepBridge),
    log,
    "bridge",
  );
  await recomment(c, "/interface/list", (await list(c, "/interface/list")).filter(isDefconf), "SafeLinkHub", log, "liste");
  await recomment(c, "/ip/dhcp-client", (await list(c, "/ip/dhcp-client")).filter(isDefconf), "SafeLinkHub WAN", log, "client DHCP");
}

// IPv4 seulement : le pare-feu d'usine de l'autre pile reste en place (sans
// lui, les ports d'administration s'ouvriraient au WAN), et le produit ne gère
// plus cette pile — voir test/remote-access-control-center.test.mjs.
const FIREWALL_MENUS = ["/ip/firewall/filter", "/ip/firewall/nat", "/ip/firewall/mangle", "/ip/firewall/raw"];

export async function sweepFactoryFirewall(c: Talker, log: string[]) {
  for (const menu of FIREWALL_MENUS) await removeRows(c, menu, (await list(c, menu)).filter(isDefconf), log, menu);
}
