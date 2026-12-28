import test from "node:test";
import assert from "node:assert/strict";
import { addTariff, checkConfig, installSnapshot, compareConfig, plainError, readSaved, vpnCost, type AssistantRouter, type Facts, type Forms } from "./assistant.ts";
import { DUALWAN_DEFAULTS } from "../mikrotik/dualwan-defaults.ts";

const router: AssistantRouter = {
  id: "r", name: "HSPT-A", model: null, status: "online", site: null, backupAt: 1, serverName: "hotspot1", saved: null,
  bridge: { name: "SAFELINKHUB-BRIDGE", gatewayIp: "10.200.5.1", subnetBits: 19, ports: ["ether3", "ether2"] }, services: ["winbox"],
  tariffs: [
    { name: "1 jour", price: 200, amount: 1, unit: "d", owned: true, active: true },
    { name: "01-MOIS", price: 5000, amount: 1, unit: "mo", owned: true, active: false },
  ],
  templateId: null,
  contact: { whatsapp: "+225 01", phone: "", vendors: [{ name: "Awa" }] },
};
const facts: Facts = { gateways: true, backedUp: true, hasWifi: true, supportsContainers: true, containerUnlocked: true, requiresUsb: false, hasUsb: false, engine: { ready: true } };
const forms = (over: Partial<Forms["hotspot"]> = {}): Forms => ({
  hotspot: { hotspotName: "A-WIFI", ssid: "A WIFI", dnsName: "a.ci", gatewayIp: "10.200.5.1", subnetBits: 19, ports: ["ether2", "ether3"], portal: true, mikhmon: true, added: [], templateId: null, whatsapp: "+225 01", phone: "", ...over },
  vpn: { services: ["winbox", "ssh"], period: "monthly" },
  wan: DUALWAN_DEFAULTS,
});
const blocks = (...a: Parameters<typeof checkConfig>) => checkConfig(...a).filter((c) => c.level === "block").map((c) => c.text);

test("une configuration correcte passe, avec ses risques annoncés", () => {
  assert.deepEqual(blocks("hotspot", forms(), router, facts), []);
  assert.ok(checkConfig("hotspot", forms(), router, facts).some((c) => c.level === "risk" && /redémarre/.test(c.text)));
});

test("le port internet, une adresse publique et un routeur muet bloquent", () => {
  assert.match(blocks("hotspot", forms({ ports: ["ether1", "ether2"] }), router, facts)[0], /reçoit internet/);
  assert.match(blocks("hotspot", forms({ gatewayIp: "8.8.8.1" }), router, facts)[0], /privée/);
  assert.match(blocks("hotspot", forms({ gatewayIp: "10.200.0.0" }), router, facts)[0], /réseau entier/);
  assert.match(blocks("hotspot", forms(), { ...router, status: "offline" }, facts)[0], /ne répond pas/);
});

test("Mobile Money exige le portail ; sans passerelle, c'est un risque", () => {
  assert.equal(blocks("mobileMoney", forms({ portal: false }), router, facts).length, 1);
  assert.ok(checkConfig("mobileMoney", forms(), router, { ...facts, gateways: false }).some((c) => c.level === "risk" && /payer/.test(c.text)));
});

test("multi-WAN : un moteur arrêté empêche d'appliquer", () => {
  assert.equal(blocks("multiwan", forms(), router, { ...facts, engine: { ready: false, reason: "arrêté" } }).length, 1);
  assert.deepEqual(blocks("multiwan", forms(), { ...router, services: [] }, facts), []);
});

test("la comparaison ne marque que ce qui change, et ne devine rien", () => {
  const rows = compareConfig("hotspot", forms({ subnetBits: 24 }), router);
  const by = (label: string) => rows.find((r) => r.label === label)!;
  assert.equal(by("Prises des clients").changed, false);
  assert.equal(by("Adresse du réseau").changed, true);
  assert.equal(by("Portail captif").now, "Non enregistré");
});

test("un accès déjà ouvert n'est pas compté deux fois", () => {
  const one = vpnCost({ services: ["ssh"], period: "monthly" }, router);
  assert.ok(one > 0);
  assert.equal(vpnCost({ services: ["winbox", "ssh"], period: "monthly" }, router), one);
});

test("les erreurs du routeur sont dites en français", () => {
  assert.equal(plainError("Could not connect: timeout"), "Le routeur ne répond pas : délai dépassé.");
  assert.equal(plainError("Connexion impossible : Router is missing connection details."), "Le routeur ne répond pas : ses identifiants de connexion manquent, ouvrez sa fiche pour les saisir.");
  assert.equal(plainError("Le routeur ne répond pas : timeout"), "Le routeur ne répond pas : délai dépassé.");
  assert.equal(plainError("Routeur introuvable."), "Routeur introuvable.");
});

test("l'installation précédente est reprise, sans mot de passe", () => {
  const saved = readSaved({ hotspotName: "A-WIFI", dnsName: "a.ci", mikhmonModel: "sf", defaultHotspotUsers: [{ name: "admin", password: "secret" }] }, "A WIFI")!;
  assert.equal(saved.mikhmonModel, "sf");
  assert.ok(!JSON.stringify(saved).includes("secret"));
  assert.equal(compareConfig("hotspot", forms(), { ...router, saved }).filter((r) => r.changed).length, 0);
  assert.equal(readSaved({ dnsName: "a.ci" }, null), null);
});

test("l'installation ne supprime ni forfait ni contact déjà en place", () => {
  const same = installSnapshot(forms().hotspot, router, false, "simple");
  assert.equal(same.offer, "simple");
  assert.deepEqual(same.customProfileMeta, [], "rien à synchroniser, donc rien à purger");
  assert.deepEqual(same.customProfiles.map((p) => p.name), ["01-JOUR"]);
  assert.equal(same.portalSupportWhatsapp, "+225 01");
  assert.equal(same.portalVendors.length, 1);
  const more = addTariff(forms().hotspot, router, 1, "h", 100);
  assert.ok(typeof more !== "string");
  // Le forfait inactif figure dans la liste : absent, le moteur l'effacerait.
  assert.deepEqual(installSnapshot(more, router, false, "simple").customProfileMeta.map((m) => m.name), ["1 jour", "01-MOIS", "01-HEURE"]);
  assert.equal(addTariff(forms().hotspot, router, 1, "d", 100), "Un tarif de cette durée existe déjà.");
});

test("une clé USB non ext4 bloque jusqu'à l'accord, jamais supposé", () => {
  const cle = { ...facts, hasUsb: true, usbToErase: { slot: "usb1", fs: "vfat" } };
  assert.equal(blocks("hotspot", forms(), router, cle).length, 1);
  assert.deepEqual(blocks("hotspot", forms({ formatUsb: true }), router, cle), []);
  assert.deepEqual(blocks("hotspot", forms({ mikhmon: false }), router, cle), []);
  assert.equal(installSnapshot(forms().hotspot, router, true, "simple").formatUsb, false);
  assert.equal(installSnapshot(forms({ formatUsb: true }).hotspot, router, true, "simple").formatUsb, true);
});
