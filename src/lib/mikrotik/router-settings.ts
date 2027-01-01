import { ROUTEROS_WIFI_COUNTRY, routerTimeZone, WIFI_COUNTRY_FALLBACK } from "@/lib/intl/router-regions";
import type { RouterOSClient } from "./client";

/** NAT, heure et pays Wi-Fi d'un routeur déjà en service : lecture, puis seulement l'écart. */

type Row = Record<string, string>;
type Talker = Pick<RouterOSClient, "talk">;
export type SettingResult = { error?: string; summary?: string };

// ── NAT ─────────────────────────────────────────────────────────────────────

/** Interfaces par lesquelles internet sort, d'après les routes par défaut actives (RouterOS 6 et 7). */
export function wanInterfaces(routes: readonly Row[], interfaces: readonly Row[]): string[] {
  const types = new Map(interfaces.map((i) => [i.name, i.type ?? ""]));
  const names = routes
    .filter((r) => r.active === "true" && r.disabled !== "true")
    .flatMap((r) => {
      const via = r["immediate-gw"] ?? r["gateway-status"] ?? "";
      const found = via.split(",").flatMap((g) => /%(.+)$/.exec(g.trim())?.[1] ?? /reachable via\s+(\S+)/.exec(g)?.[1] ?? []);
      return found.length ? found : (r.gateway ?? "").split(",").filter((g) => types.has(g));
    });
  // Nos tunnels d'administration ne sont jamais la sortie des clients.
  return [...new Set(names)].filter((n) => types.has(n) && !/^(wg|ovpn-out|sstp-out)$/.test(types.get(n)!));
}

/** Champs qui réservent la règle à une partie du trafic : elle ne donne alors pas internet aux clients. */
const NARROWING = ["protocol", "dst-address", "dst-address-list", "dst-port", "src-port", "src-address-list", "connection-mark", "packet-mark", "routing-mark", "in-interface", "in-interface-list", "ipsec-policy"];

function servesWan(rule: Row, wan: string, lists: readonly Row[]): boolean {
  if (rule.chain !== "srcnat" || !/^(masquerade|src-nat)$/.test(rule.action ?? "")) return false;
  // `ipsec-policy=out,none` est la règle d'usine : elle ne réserve rien.
  if (NARROWING.some((k) => rule[k] && !(k === "ipsec-policy" && rule[k] === "out,none"))) return false;
  const matches = (value: string, hit: (v: string) => boolean) => (value.startsWith("!") ? !hit(value.slice(1)) : hit(value));
  if (rule["out-interface"]) return matches(rule["out-interface"], (v) => v === wan);
  if (rule["out-interface-list"]) return matches(rule["out-interface-list"], (v) => v === "all" || lists.some((m) => m.list === v && m.interface === wan && m.disabled !== "true"));
  return !/docker/i.test(rule.comment ?? "");
}

/** Sorties internet sans NAT actif. */
export const wansWithoutNat = (wans: readonly string[], nat: readonly Row[], lists: readonly Row[]) =>
  wans.filter((wan) => !nat.some((r) => r.disabled !== "true" && servesWan(r, wan, lists)));

/** Copies strictement identiques : la première seule travaille, les suivantes ne font que charger la liste. */
export function duplicateNat(nat: readonly Row[]): string[] {
  const seen = new Set<string>();
  return nat.flatMap((r) => {
    if (r.dynamic === "true" || !r[".id"] || !/^(masquerade|src-nat|dst-nat)$/.test(r.action ?? "")) return [];
    const key = JSON.stringify(Object.entries(r).filter(([k]) => ![".id", "bytes", "packets", "comment"].includes(k)).sort());
    if (seen.has(key)) return [r[".id"]];
    seen.add(key);
    return [];
  });
}

export async function readNatState(client: Talker, timeoutMs = 20_000) {
  const routes = await client.talk(["/ip/route/print", "?dst-address=0.0.0.0/0"], timeoutMs);
  const interfaces = await client.talk(["/interface/print", "=.proplist=name,type"], timeoutMs);
  const nat = await client.talk(["/ip/firewall/nat/print"], timeoutMs);
  const lists = await client.talk(["/interface/list/member/print"], timeoutMs);
  const wans = wanInterfaces(routes, interfaces);
  return { wans, nat, lists, missing: wansWithoutNat(wans, nat, lists) };
}

export async function repairNat(client: Talker): Promise<SettingResult> {
  // Aucun `.catch(() => [])` : une lecture refusée passerait pour « aucune règle » et en ajouterait une.
  const { wans, nat, lists, missing } = await readNatState(client);
  if (wans.length === 0) return { error: "Le routeur n'a pas de sortie internet : vérifiez la box, le câble et l'abonnement. Le NAT n'a pas été modifié." };
  const done: string[] = [];
  for (const wan of missing) {
    const off = nat.find((r) => r[".id"] && r.disabled === "true" && (r["out-interface"] || r["out-interface-list"]) && servesWan(r, wan, lists));
    if (off) await client.talk(["/ip/firewall/nat/set", `=.id=${off[".id"]}`, "=disabled=no"], 20_000);
    else await client.talk(["/ip/firewall/nat/add", "=chain=srcnat", "=action=masquerade", `=out-interface=${wan}`, "=comment=SafeLinkHub : internet des clients"], 20_000);
    done.push(wan);
  }
  const copies = duplicateNat(nat);
  if (copies.length) await client.talk(["/ip/firewall/nat/remove", `=.id=${copies.join(",")}`], 20_000);
  const after = await readNatState(client);
  if (after.missing.length) return { error: "Le routeur n'a pas gardé la règle NAT. Réessayez, ou relancez l'installation automatique." };
  if (done.length === 0 && copies.length === 0) return { summary: "NAT déjà correct : rien n'a été modifié." };
  if (done.length === 0) return { summary: `NAT correct. ${copies.length} règle(s) en double retirée(s).` };
  return { summary: `NAT rétabli sur : ${done.join(", ")}. ${copies.length} règle(s) en double retirée(s).` };
}

// ── Heure ───────────────────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Côte d'Ivoire d'abord, Cloudflare en secours. En adresses : l'heure doit revenir même sans DNS. */
export const NTP_SERVERS = ["196.200.131.160", "196.10.52.57", "162.159.200.1"];
export const CLOCK_TOLERANCE_MS = 120_000;

/** Décalage du fuseau du routeur avec l'heure universelle, en ms. */
function gmtOffset(clock: Row | undefined): number | null {
  const o = /^([+-])(\d{2}):(\d{2})/.exec(clock?.["gmt-offset"] ?? "");
  return o && (o[1] === "-" ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * 60_000;
}

/** Écart de l'horloge du routeur avec l'heure réelle, en ms ; null si illisible. */
export function clockDrift(clock: Row | undefined, now = Date.now()): number | null {
  const date = clock?.date?.replace(/^([a-z]{3})\/(\d{2})\/(\d{4})$/, (_, m, d, y) => `${y}-${String(MONTHS.indexOf(m) + 1).padStart(2, "0")}-${d}`);
  const offset = gmtOffset(clock);
  const local = Date.parse(`${date}T${clock?.time}Z`);
  return offset === null || Number.isNaN(local) ? null : local - offset - now;
}

/** Le fuseau du routeur donne-t-il la même heure que celui du pays ? Abidjan et Dakar : oui. */
export function sameOffset(clock: Row | undefined, zone: string, now = Date.now()): boolean {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  return (clock?.["gmt-offset"] ?? "").slice(0, 6) === (name.slice(3) || "+00:00");
}

export async function repairClock(client: Talker, iso2: string | null, now = () => Date.now()): Promise<SettingResult> {
  const read = async () => (await client.talk(["/system/clock/print"], 20_000))[0];
  const before = await read();
  const zone = routerTimeZone(iso2);
  const changeZone = Boolean(zone && before?.["time-zone-name"] !== zone);
  if (changeZone) await client.talk(["/system/clock/set", "=time-zone-autodetect=no", `=time-zone-name=${zone}`], 20_000);

  // RouterOS 7 tient une liste de serveurs ; RouterOS 6, deux cases.
  const servers = await client.talk(["/system/ntp/client/servers/print"], 20_000).catch(() => null);
  if (servers) {
    for (const s of NTP_SERVERS) if (!servers.some((r) => r.address === s)) await client.talk(["/system/ntp/client/servers/add", `=address=${s}`], 20_000);
    await client.talk(["/system/ntp/client/set", "=enabled=yes"], 20_000);
  } else {
    await client.talk(["/system/ntp/client/set", "=enabled=yes", `=primary-ntp=${NTP_SERVERS[0]}`, `=secondary-ntp=${NTP_SERVERS[2]}`], 20_000);
  }

  // Sans attendre le NTP, que certains fournisseurs bloquent : l'heure vient d'ici.
  const clock = await read();
  const drift = clockDrift(clock, now());
  if (drift !== null && Math.abs(drift) > 5_000) {
    const local = new Date(now() + gmtOffset(clock)!).toISOString();
    const [y, m, d] = local.slice(0, 10).split("-");
    const date = clock.date.includes("/") ? `${MONTHS[Number(m) - 1]}/${d}/${y}` : `${y}-${m}-${d}`;
    await client.talk(["/system/clock/set", `=date=${date}`, `=time=${local.slice(11, 19)}`], 20_000);
  }
  const after = await read();
  const left = clockDrift(after, now());
  if (left === null || Math.abs(left) > CLOCK_TOLERANCE_MS) return { error: "Le routeur n'a pas gardé la bonne heure. Réessayez dans une minute." };
  return { summary: `Routeur à l'heure : ${after.time.slice(0, 5)} (${after["time-zone-name"]}). Il se remettra à l'heure seul par internet.` };
}

// ── Pays Wi-Fi ──────────────────────────────────────────────────────────────

const wifiName = (iso2: string) => (iso2 === WIFI_COUNTRY_FALLBACK ? "United States" : ROUTEROS_WIFI_COUNTRY[iso2]);

/**
 * Ancien pilote (`/interface/wireless`) : cette radio pourrait-elle encore émettre
 * avec les canaux de ce pays ? L'Afrique du Sud, par exemple, n'y a aucun canal
 * 2,4 GHz. `ranges` : « 2402-2482/b,g…,5170-5250/a… », relevé sur RouterOS 7.25.3.
 */
export function legacyRadioFits(radio: Row, ranges: string): boolean {
  const spans = [...ranges.matchAll(/(?:^|,)(\d{4})-(\d{4})\//g)].map((m) => [Number(m[1]), Number(m[2])]);
  const fixed = Number(radio.frequency);
  if (fixed) return spans.some(([from, to]) => fixed >= from && fixed <= to);
  const five = (radio.band ?? "").startsWith("5");
  return spans.some(([from]) => from >= 5000 === five);
}

/**
 * Pose le pays sur les radios. Un pays n'autorise pas les mêmes canaux : si une
 * radio qui émettait se tait, l'ancien pays revient.
 */
export async function setWifiCountry(client: Talker, iso2: string, pauseMs = 4_000): Promise<SettingResult> {
  const country = wifiName(iso2.trim().toUpperCase());
  if (!country) return { error: "RouterOS ne propose pas ce pays. Choisissez-en un dans la liste : Santé, Entretien, Pays du Wi-Fi." };
  const read = () => client.talk(["/interface/wifi/print", "=detail="], 20_000);
  // Un réseau secondaire (master-interface) suit sa radio ; une borne CAPsMAN se règle sur son contrôleur.
  const radios = (await read().catch(() => [])).filter((r) => r.name && !r["master-interface"] && r.dynamic !== "true");
  if (radios.length === 0) {
    const old = (await client.talk(["/interface/wireless/print"], 20_000).catch(() => [])).filter((r) => r.name && !r["master-interface"]);
    if (old.length === 0) return { error: "Ce routeur n'a pas de Wi-Fi intégré : le pays se règle sur vos bornes." };
    // Sa liste de pays est plus courte : ni Côte d'Ivoire, ni Sénégal, ni Burkina Faso.
    const name = country === "United States" ? "united states3" : country.toLowerCase();
    const info = await client.talk(["/interface/wireless/info/country-info", `=country=${name}`], 20_000).catch((err) => {
      if (/does not match/i.test(String(err))) return null;
      throw err;
    });
    if (!info) return { error: "Le Wi-Fi de ce modèle ancien ne propose pas ce pays. Rien n'a été modifié : il fonctionne déjà sans." };
    if (!old.every((r) => legacyRadioFits(r, info[0]?.ranges ?? ""))) return { error: "Le canal actuel du Wi-Fi n'est pas permis dans ce pays. Rien n'a été modifié." };
    for (const r of old) await client.talk(["/interface/wireless/set", `=.id=${r[".id"]}`, `=country=${name}`], 20_000);
    return { summary: `Pays du Wi-Fi : ${country}, sur ${old.map((r) => r.name).join(", ")}.` };
  }
  const todo = radios.filter((r) => r["configuration.country"] !== country);
  if (todo.length === 0) return { summary: `Pays du Wi-Fi déjà réglé : ${country}.` };
  for (const r of todo) await client.talk(["/interface/wifi/set", `=.id=${r[".id"]}`, `=configuration.country=${country}`, "=channel.skip-dfs-channels=all"], 20_000);

  const emitting = todo.filter((r) => r.disabled !== "true" && r.inactive !== "true").map((r) => r.name);
  let silent = emitting;
  for (let i = 0; i < 10 && silent.length; i++) {
    await new Promise((done) => setTimeout(done, pauseMs));
    const rows = await read();
    silent = emitting.filter((n) => rows.find((r) => r.name === n)?.inactive === "true");
  }
  if (silent.length === 0) return { summary: `Pays du Wi-Fi : ${country}, sur ${todo.map((r) => r.name).join(", ")}.` };
  for (const r of todo) {
    for (const key of ["configuration.country", "channel.skip-dfs-channels"])
      await client.talk(r[key] ? ["/interface/wifi/set", `=.id=${r[".id"]}`, `=${key}=${r[key]}`] : ["/interface/wifi/unset", `=.id=${r[".id"]}`, `=value-name=${key}`], 20_000);
  }
  return { error: `Le Wi-Fi n'émettait plus sur ${silent.join(", ")} avec ce pays : l'ancien réglage est revenu.` };
}
