import assert from "node:assert/strict";
import { test } from "node:test";
import type { RouterOSClient } from "./client";
import { PAYMENT_WALLED_GARDEN_HOSTS, addressListDnsEntries, ensureWalledGarden, walledGardenHosts, wildcardDomains } from "./walled-garden";

test("app MoMo : son API *.momo.africa est autorisée avant connexion (sinon « Erreur réseau »)", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.momo.africa"));
  assert.ok(wildcardDomains().includes("momo.africa"));
});

test("app Djamo : son API *.djamo.io est autorisée avant connexion (sinon erreur à l'ouverture)", () => {
  assert.ok(wildcardDomains().includes("djamo.io"));
  const hosts = walledGardenHosts("safelinkhub.io");
  for (const h of ["apiv2-production-civ.djamo.io", "authv2-production-civ.djamo.io", "atlas-production-civ.djamo.io"]) {
    assert.ok(hosts.includes(h), h);
  }
});

test("app Moov Money : ses serveurs *.greenpayci.com sont autorisés avant connexion", () => {
  assert.ok(PAYMENT_WALLED_GARDEN_HOSTS.includes("*.greenpayci.com"));
  assert.ok(wildcardDomains().includes("greenpayci.com"));
});

// 08/12/2026 : serveurs NOMMÉS des apps MoMo / Moov (Flooz) en plus des jokers —
// entrées concrètes = ouvertes par adresse (walled-garden ip) dès l'installation,
// même quand le téléphone ne redemande pas le DNS au routeur.
test("MoMo et Moov : serveurs nommés autorisés, lien d'app MoMo compris", () => {
  const hosts = walledGardenHosts("safelinkhub.io");
  for (const h of [
    "appbiz.momo.africa",
    "mobile.momo.africa",
    "app.momo.africa",
    "www.momo.africa",
    "momo.mtn.ci",
    "mtnmymomo.onelink.me",
    "www.moov-africa.ci",
    "www.greenpayci.com",
    "crm.greenpayci.com",
    "routinecommercial.greenpayci.com",
  ]) {
    assert.ok(hosts.includes(h), h);
  }
  // onelink.me n'est couvert par aucun joker → sa propre entrée DNS FWD.
  assert.ok(addressListDnsEntries().some((e) => e.name === "mtnmymomo.onelink.me" && !e.matchSubdomain));
});

test("FeexPay : son site et les pages opérateur où il envoie le client passent avant connexion", () => {
  assert.ok(walledGardenHosts("safelinkhub.io").includes("feexpay.me"));
  // pay.wave.com, mpayment.orange-money.com, pay.djamo.com, sous-domaines FeexPay.
  for (const d of ["feexpay.me", "wave.com", "orange-money.com", "djamo.com"]) assert.ok(wildcardDomains().includes(d), d);
});

/** Routeur en mémoire : quatre tables, des ids, aucun contrôle de doublon (comme le vrai hotspot). */
function fauxRouteur() {
  const tables = new Map<string, Record<string, string>[]>();
  let id = 0;
  let ecritures = 0;
  const talk = async (words: string[]) => {
    await new Promise((r) => setImmediate(r));
    const [, path, verbe] = /^(.*)\/(\w+)$/.exec(words[0])!;
    const rows = tables.get(path) ?? [];
    const attrs = Object.fromEntries(words.slice(1).map((w) => w.slice(1).split(/=(.*)/, 2)));
    if (verbe === "print") {
      const comments = words.filter((w) => w.startsWith("?comment=")).map((w) => w.slice(9));
      return rows.filter((r) => comments.length === 0 || comments.includes(r.comment)).map((r) => ({ ...r }));
    }
    ecritures++;
    if (verbe === "add") tables.set(path, [...rows, { ".id": `*${++id}`, ...attrs }]);
    if (verbe === "remove") tables.set(path, rows.filter((r) => r[".id"] !== attrs.numbers));
    return [];
  };
  const client = {
    talk,
    talkBatch: (cmds: string[][]) => Promise.allSettled(cmds.map(talk)),
  } as unknown as RouterOSClient;
  return { client, tables, ecritures: () => ecritures };
}

const L7 = "/ip/hotspot/walled-garden";
// Adresse littérale : rien à résoudre pour l'application, le test reste hors ligne
// (les adresses de paiement non résolues sont simplement absentes).
const APP = "203.0.113.7";

test("walled-garden : complet au 1er passage, aucune écriture au 2e", async () => {
  const r = fauxRouteur();
  const premier = await ensureWalledGarden(r.client, APP);
  assert.deepEqual([premier.failed, premier.removed], [[], 0]);
  assert.deepEqual(r.tables.get(L7)!.map((x) => x["dst-host"]), walledGardenHosts(APP));
  const apres = r.ecritures();
  await ensureWalledGarden(r.client, APP);
  assert.equal(r.ecritures(), apres);
});

test("walled-garden : deux passages en même temps ne laissent qu'une entrée par hôte", async () => {
  const r = fauxRouteur();
  await Promise.all([ensureWalledGarden(r.client, APP), ensureWalledGarden(r.client, APP)]);
  const hotes = r.tables.get(L7)!.map((x) => x["dst-host"]);
  assert.equal(new Set(hotes).size, hotes.length);
  assert.deepEqual([...hotes].sort(), [...walledGardenHosts(APP)].sort());
});

test("walled-garden : table illisible → rien n'est écrit", async () => {
  const r = fauxRouteur();
  const sourd = { ...r.client, talk: async () => Promise.reject(new Error("Read timed out")) } as unknown as RouterOSClient;
  await assert.rejects(ensureWalledGarden(sourd, APP), /timed out/);
  assert.equal(r.ecritures(), 0);
});

test("fiches MoMo et Moov : ouvertes avant connexion, sans ouvrir Google ni la sonde Apple", () => {
  const hosts = walledGardenHosts("safelinkhub.io");
  const dns = addressListDnsEntries().map((e) => e.name);
  for (const h of ["mymtnapp2.mtn.co.ug", "apps.apple.com"]) {
    assert.ok(hosts.includes(h), h);
    assert.ok(dns.includes(h), `${h} : aussi dans la voie de paiement`);
  }
  for (const h of ["play.google.com", "captive.apple.com", "www.apple.com", "*.apple.com"]) {
    assert.ok(!hosts.includes(h), h);
  }
});
