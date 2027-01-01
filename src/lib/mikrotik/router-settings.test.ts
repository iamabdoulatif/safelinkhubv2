import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTEROS_WIFI_COUNTRY, routerTimeZone } from "@/lib/intl/router-regions";
import { COUNTRIES } from "@/lib/intl/countries";
import { clockDrift, duplicateNat, legacyRadioFits, sameOffset, setWifiCountry, wanInterfaces, wansWithoutNat } from "./router-settings";

const INTERFACES = [{ name: "ether1", type: "ether" }, { name: "lte1", type: "lte" }, { name: "slh-vpn", type: "wg" }, { name: "pppoe-out1", type: "pppoe-out" }];

test("sorties internet : RouterOS 6 et 7, deux liaisons, jamais notre tunnel", () => {
  assert.deepEqual(wanInterfaces([{ active: "true", "immediate-gw": "10.0.2.2%ether1" }, { active: "true", "immediate-gw": "10.66.0.1%slh-vpn" }, { "immediate-gw": "1.1.1.1%lte1" }], INTERFACES), ["ether1"]);
  assert.deepEqual(wanInterfaces([{ active: "true", "gateway-status": "10.0.2.2 reachable via  ether1", gateway: "10.0.2.2" }], INTERFACES), ["ether1"]);
  assert.deepEqual(wanInterfaces([{ active: "true", "immediate-gw": "pppoe-out1", gateway: "pppoe-out1" }, { active: "true", "immediate-gw": "9.9.9.9%lte1" }], INTERFACES), ["pppoe-out1", "lte1"]);
});

test("NAT : une règle éteinte, réservée, ou celle de MikHmon ne donne pas internet aux clients", () => {
  const regle = (r: Record<string, string>) => wansWithoutNat(["ether1"], [{ chain: "srcnat", action: "masquerade", ...r }], [{ list: "WAN", interface: "ether1" }]);
  assert.deepEqual(regle({ "out-interface": "ether1" }), []);
  assert.deepEqual(regle({ "out-interface-list": "WAN", "ipsec-policy": "out,none" }), []);
  assert.deepEqual(regle({ "src-address": "10.0.0.0/20", comment: "masquerade hotspot network" }), []);
  assert.deepEqual(regle({ "out-interface": "ether1", disabled: "true" }), ["ether1"]);
  assert.deepEqual(regle({ "out-interface": "ether2" }), ["ether1"]);
  assert.deepEqual(regle({ protocol: "tcp", "dst-port": "18443" }), ["ether1"]);
  assert.deepEqual(regle({ "src-address": "172.17.0.0/24", comment: "Docker NAT" }), ["ether1"]);
});

test("doublons : seules les copies exactes partent, jamais une règle dynamique", () => {
  const r = { chain: "srcnat", action: "masquerade", "out-interface": "ether1" };
  assert.deepEqual(duplicateNat([{ ".id": "*1", ...r, bytes: "9" }, { ".id": "*2", ...r }, { ".id": "*3", ...r, disabled: "true" }, { ".id": "*4", ...r, dynamic: "true" }]), ["*2"]);
});

test("horloge : écart calculé malgré le fuseau et les deux formats de date", () => {
  const now = Date.parse("2027-01-01T10:00:00Z");
  assert.equal(clockDrift({ date: "2027-01-01", time: "11:00:00", "gmt-offset": "+01:00" }, now), 0);
  assert.equal(clockDrift({ date: "jan/01/2027", time: "10:05:00", "gmt-offset": "+00:00" }, now), 300_000);
  assert.equal(clockDrift({}, now), null);
  assert.ok(sameOffset({ "gmt-offset": "+00:00" }, "Africa/Dakar", now));
  assert.ok(!sameOffset({ "gmt-offset": "+00:00" }, "Africa/Porto-Novo", now));
});

test("chaque pays proposé à l'inscription a un fuseau valable", () => {
  for (const c of COUNTRIES) if (c.iso2 !== "XX") assert.doesNotThrow(() => new Intl.DateTimeFormat("fr", { timeZone: routerTimeZone(c.iso2)! }), c.name);
  for (const absent of ["BJ", "ML", "NE", "GA", "GN"]) assert.equal(ROUTEROS_WIFI_COUNTRY[absent], undefined, absent);
});

function radio(seTait: boolean) {
  const r: Record<string, string> = { ".id": "*1", name: "wifi1", "configuration.country": "United States" };
  const client = { async talk(w: string[]) {
    if (w[0].endsWith("/set")) for (const x of w.slice(2)) { const [, k, v] = /^=([^=]+)=(.*)$/.exec(x)!; r[k] = v; }
    if (w[0].endsWith("/unset")) delete r[w[2].split("=")[2]];
    r.inactive = String(seTait && r["configuration.country"] !== "United States");
    return w[0].endsWith("/print") ? [{ ...r }] : [];
  } };
  return { r, client };
}

test("pays Wi-Fi : posé ; si la radio se tait, l'ancien réglage revient", async () => {
  const bon = radio(false);
  assert.match((await setWifiCountry(bon.client, "ci", 0)).summary ?? "", /Ivory Coast, sur wifi1/);
  const muet = radio(true);
  assert.match((await setWifiCountry(muet.client, "CI", 0)).error ?? "", /ancien réglage est revenu/);
  assert.equal(muet.r["configuration.country"], "United States");
  assert.equal(muet.r["channel.skip-dfs-channels"], undefined);
  assert.match((await setWifiCountry(bon.client, "ML", 0)).error ?? "", /ne propose pas/);
});

test("ancien Wi-Fi : pays inconnu ou canal interdit, la radio n'est pas touchée", async () => {
  const kenya = "2402-2482/b,g,gn20,gn40(20dBm),2417-2457/g-turbo(20dBm),5170-5250/a,an20,ac80+80(23dBm)/passive,indoor";
  assert.ok(legacyRadioFits({ band: "2ghz-b/g/n", frequency: "auto" }, kenya));
  assert.ok(!legacyRadioFits({ band: "5ghz-a/n/ac", frequency: "5745" }, kenya));
  assert.ok(!legacyRadioFits({ band: "2ghz-b/g/n", frequency: "auto" }, "5170-5250/a,an20(17dBm)/indoor"));
  const ecrits: string[][] = [];
  const client = (ranges?: string) => ({ async talk(w: string[]) {
    if (w[0] === "/interface/wifi/print") throw new Error("no such command prefix");
    if (w[0].endsWith("/print")) return [{ ".id": "*1", name: "wlan1", band: "2ghz-b/g/n", frequency: "2437" }];
    if (w[0].endsWith("/country-info")) { if (!ranges) throw new Error("input does not match any value of country"); return [{ ranges }]; }
    ecrits.push(w);
    return [];
  } });
  assert.match((await setWifiCountry(client(), "CI", 0)).error ?? "", /modèle ancien/);
  assert.match((await setWifiCountry(client("5170-5250/a(17dBm)/indoor"), "ZA", 0)).error ?? "", /canal actuel/);
  assert.equal(ecrits.length, 0);
  assert.match((await setWifiCountry(client(kenya), "KE", 0)).summary ?? "", /Kenya, sur wlan1/);
  assert.deepEqual(ecrits, [["/interface/wireless/set", "=.id=*1", "=country=kenya"]]);
});
