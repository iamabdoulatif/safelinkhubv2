import test from "node:test";
import assert from "node:assert/strict";
import {
  WALLED_GARDEN_COMMENT,
  doublons,
  ecartRegles,
  inspectWalledGarden,
  walledGardenANettoyer,
  walledGardenBloquant,
  walledGardenIncomplet,
  walledGardenDetail,
} from "./walled-garden-inspect";

const attendus = {
  l7: ["safelinkhub.io", "*.safelinkhub.io", "checkout.geniuspay.io"],
  ip: ["safelinkhub.io", "checkout.geniuspay.io"],
  appHost: "safelinkhub.io",
};

const ligne = (h: string) => ({ "dst-host": h });
const aNous = (h: string) => ({ ...ligne(h), comment: WALLED_GARDEN_COMMENT });

test("liste complète : rien à signaler", () => {
  const state = inspectWalledGarden(
    attendus.l7.map(ligne),
    attendus.ip.map(ligne),
    attendus,
  );
  assert.equal(walledGardenBloquant(state), false);
  assert.equal(walledGardenIncomplet(state), false);
});

test("l'app autorisée en HTTP mais pas en HTTPS reste bloquante", () => {
  // Le portail joint l'API en HTTPS : la seule table L7 ne suffit pas.
  const state = inspectWalledGarden(attendus.l7.map(ligne), [ligne("checkout.geniuspay.io")], attendus);
  assert.equal(state.appJoignable, false);
  assert.equal(walledGardenBloquant(state), true);
  assert.deepEqual(state.manquantsIp, ["safelinkhub.io"]);
  assert.match(walledGardenDetail(state, "safelinkhub.io"), /port 443/);
});

test("entrées empoisonnées par un serveur de développement", () => {
  const state = inspectWalledGarden(
    [aNous("0.0.0.0:3000"), aNous("*.0.0.0.0:3000")],
    [],
    attendus,
  );
  assert.equal(walledGardenBloquant(state), true);
  assert.deepEqual(state.perimes, ["0.0.0.0:3000", "*.0.0.0.0:3000"]);
  assert.match(walledGardenDetail(state, "safelinkhub.io"), /périmées/);
});

test("un hôte de paiement manquant n'est pas bloquant, seulement incomplet", () => {
  const state = inspectWalledGarden(
    [ligne("safelinkhub.io"), ligne("*.safelinkhub.io")],
    [ligne("safelinkhub.io")],
    attendus,
  );
  assert.equal(walledGardenBloquant(state), false);
  assert.equal(walledGardenIncomplet(state), true);
  assert.deepEqual(state.manquants, ["checkout.geniuspay.io"]);
});

test("la casse d'un dst-host ne fait pas croire à un manque", () => {
  const state = inspectWalledGarden(
    attendus.l7.map((h) => ligne(h.toUpperCase())),
    attendus.ip.map((h) => ligne(h.toUpperCase())),
    attendus,
  );
  assert.equal(walledGardenBloquant(state), false);
  assert.deepEqual(state.perimes, []);
});

test("la règle par nom ne suffit pas : sans ancrage par adresse, c'est bloquant", () => {
  // Le cas YAHYA WIFI : safelinkhub.io figure dans les deux tables, et le
  // portail n'y arrive toujours pas parce que rien n'accepte SES adresses.
  const state = inspectWalledGarden(
    attendus.l7.map(ligne),
    attendus.ip.map(ligne),
    { ...attendus, addresses: ["104.21.13.231", "172.67.133.105"] },
  );
  assert.equal(state.appJoignable, true, "le nom est bien autorisé");
  assert.deepEqual(state.ancrageManquant, ["104.21.13.231", "172.67.133.105"]);
  assert.equal(walledGardenBloquant(state), true);
  assert.match(walledGardenDetail(state, "safelinkhub.io"), /n'est pas ancré/);
});

test("ancrage posé : plus rien à signaler", () => {
  const state = inspectWalledGarden(
    attendus.l7.map(ligne),
    [
      ...attendus.ip.map(ligne),
      { "dst-address": "104.21.13.231", comment: "safelinkhub-app-pin" },
      { "dst-address": "172.67.133.105", comment: "safelinkhub-app-pin" },
    ],
    { ...attendus, addresses: ["104.21.13.231", "172.67.133.105"] },
  );
  assert.deepEqual(state.ancrageManquant, []);
  assert.equal(walledGardenBloquant(state), false);
  assert.deepEqual(state.ancrees, ["104.21.13.231", "172.67.133.105"]);
});

// ── Doublons et écart (24/12/2026) ─────────────────────────────────────────

const regle = (id: string, host: string, plus: Record<string, string> = {}) => ({
  ".id": id, "dst-host": host, action: "allow", comment: WALLED_GARDEN_COMMENT, ...plus,
});

test("une entrée ajoutée par l'exploitant n'est ni périmée ni en double", () => {
  const state = inspectWalledGarden(
    [...attendus.l7.map(aNous), ligne("*.netflix.com")],
    attendus.ip.map(aNous),
    attendus,
  );
  assert.equal(walledGardenIncomplet(state), false);
  assert.equal(walledGardenANettoyer(state), false);
});

test("nos copies en trop se voient dans le diagnostic", () => {
  const state = inspectWalledGarden([...attendus.l7, ...attendus.l7].map(aNous), attendus.ip.map(aNous), attendus);
  assert.equal(state.doublons, 3);
  assert.equal(walledGardenIncomplet(state), false);
  assert.equal(walledGardenANettoyer(state), true);
  assert.match(walledGardenDetail(state, "safelinkhub.io"), /3 entrée\(s\) en double/);
});

test("un hôte désactivé sur le routeur compte comme manquant", () => {
  const l7 = attendus.l7.map((h) => ({ ...aNous(h), disabled: String(h === "checkout.geniuspay.io") }));
  assert.deepEqual(inspectWalledGarden(l7, attendus.ip.map(aNous), attendus).manquants, ["checkout.geniuspay.io"]);
});

test("ne sont pas des doublons : la paire tcp/udp et les lignes créées par le routeur", () => {
  const paire = ["tcp", "udp"].map((protocol) => regle(protocol, "wave.com", { protocol, "dst-port": "443" }));
  const dynamiques = ["*1", "*2"].map((id) => ({ ".id": id, "dst-address": "1.2.3.4", "dst-port": "443", action: "allow", dynamic: "true", comment: "wave.com" }));
  assert.deepEqual(doublons([...paire, ...dynamiques]), []);
});

test("écart nul : une liste déjà bonne ne provoque aucune écriture", () => {
  const voulues = [{ "dst-host": "a.ci", action: "allow" }, { name: "wave.com", type: "FWD", "match-subdomain": "yes" }];
  const posees = [regle("*1", "A.ci", { dynamic: "false", disabled: "false", hits: "9" }), { ".id": "*2", name: "wave.com", type: "FWD", "match-subdomain": "true", ttl: "1d", comment: WALLED_GARDEN_COMMENT }];
  assert.deepEqual(ecartRegles(posees, voulues), { retirer: [], ajouter: [] });
});

test("écart : une copie gardée, le périmé retiré, le manquant ajouté, le manuel intact", () => {
  const voulues = ["a.ci", "b.ci", "c.ci"].map((h) => ({ "dst-host": h, action: "allow" }));
  const { retirer, ajouter } = ecartRegles(
    [
      regle("*1", "a.ci"),
      regle("*2", "a.ci"), // copie
      regle("*3", "vieux.ci"), // périmé
      regle("*4", "b.ci"), // déjà autorisé par l'exploitant (*5)
      { ".id": "*5", "dst-host": "b.ci", action: "allow", comment: "perso" },
      { ".id": "*6", "dst-host": "perso.ci", action: "allow" },
      { ".id": "*7", "dst-host": "c.ci", action: "allow", server: "hs2" }, // plus étroite : ne suffit pas
    ],
    voulues,
  );
  assert.deepEqual(retirer, ["*2", "*3", "*4"]);
  assert.deepEqual(ajouter.map((r) => r["dst-host"]), ["c.ci"]);
});
