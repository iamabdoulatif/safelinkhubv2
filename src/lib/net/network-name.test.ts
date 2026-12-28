import assert from "node:assert/strict";
import { it } from "node:test";
import { mainName, networkNames, SSID_MAX } from "./network-name";

it("toutes les écritures d'un même commerce donnent le même nom", () => {
  for (const raw of ["Hotspot-Aldjouma", "HSPT-ALDJOUMA", "hotspot_aldjouma", "WIFI-ALDJOUMA", "HS-ALDJOUMA", "ALDJOUMA-HOTSPOT", "Aldjouma", "  Wi-Fi  Aldjouma "]) {
    assert.equal(mainName(raw), "ALDJOUMA", raw);
  }
});

it("SSID et hotspot attendus", () => {
  const cases: [string, string, string][] = [
    ["Hotspot-Fouanga", "FOUANGA WIFI", "FOUANGA-WIFI"],
    ["HSPT-KORHOGO", "KORHOGO WIFI", "KORHOGO-WIFI"],
    ["WIFI-BOUAKE", "BOUAKE WIFI", "BOUAKE-WIFI"],
    ["Hotspot-SafeLink-Africa", "SAFELINK AFRICA WIFI", "SAFELINK-AFRICA-WIFI"],
    ["Hotspot-Abidjan-Cocody", "ABIDJAN COCODY WIFI", "ABIDJAN-COCODY-WIFI"],
    ["Café Léa", "CAFE LEA WIFI", "CAFE-LEA-WIFI"],
  ];
  for (const [raw, ssid, hotspot] of cases) {
    assert.deepEqual([networkNames(raw)?.ssid, networkNames(raw)?.hotspot], [ssid, hotspot]);
  }
});

it("un mot technique collé au nom n'est pas retiré", () => {
  assert.equal(mainName("HSBC"), "HSBC");
  assert.equal(mainName("WIFILAND"), "WIFILAND");
  assert.equal(mainName("Chez Wifi Plaza"), "CHEZ WIFI PLAZA");
});

it("rien à proposer pour un nom vide, technique ou d'usine", () => {
  for (const raw of ["", "---", "HOTSPOT", "WIFI-HS", "MikroTik", "Router"]) assert.equal(networkNames(raw), null, raw);
});

it("le SSID tient toujours dans la limite du Wi-Fi", () => {
  for (const raw of ["Hotspot-Residence-Universitaire-Yamoussoukro-Nord", "A".repeat(60)]) {
    const names = networkNames(raw)!;
    for (const v of names.variants) assert.ok(Buffer.byteLength(v) <= SSID_MAX, v);
  }
  assert.equal(networkNames("Hotspot-Residence-Universitaire-Yamoussoukro-Nord")?.ssid, "RESIDENCE UNIVERSITAIRE WIFI");
});
