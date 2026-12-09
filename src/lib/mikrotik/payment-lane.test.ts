import assert from "node:assert/strict";
import { test } from "node:test";
import { ANDROID_PROBE_TLS_HOSTS, APPLE_NETWORKS, paymentLaneScriptLines, paymentLaneUser } from "./payment-lane";

test("paymentLaneUser : dérivé du MAC, sans séparateurs", () => {
  assert.equal(paymentLaneUser("5A:AC:A9:24:BF:63"), "pay-5aaca924bf63");
});

test("paymentLaneScriptLines : profil, sondes en FWD, accept avant reject, en tête du forward", () => {
  const lines = paymentLaneScriptLines(["188.114.96.2"], "safelinkhub-walled-garden");
  const script = lines.join("\n");
  assert.match(script, /user profile add name="slh-paiement" address-list="slh-paiement" session-timeout=10m/);
  assert.match(script, /dns static add name="captive\.apple\.com" type=FWD .*address-list="slh-paiement-ok"/);
  assert.match(script, /address-list add list="slh-paiement-ok" address=188\.114\.96\.2/);
  // Ajout inversé : le reject est ajouté AVANT les accept pour finir DERRIÈRE eux.
  const reject = lines.findIndex((l) => l.includes("action=reject"));
  const acceptWg = lines.findIndex((l) => l.includes('dst-address-list="safelinkhub-walled-garden" action=accept'));
  assert.ok(reject >= 0 && acceptWg > reject);
  assert.ok(lines.filter((l) => l.includes("place-before=")).length === 3 + 1 + ANDROID_PROBE_TLS_HOSTS.length);
});

// Vidéo du 07/12/2026 : la fenêtre captive Android se fermait en plein paiement
// parce que la voie laissait passer sa sonde generate_204.
test("paymentLaneScriptLines : sondes Android rejetées, en tête, jamais autorisées", () => {
  const lines = paymentLaneScriptLines(["188.114.96.2"], "safelinkhub-walled-garden");
  const script = lines.join("\n");
  assert.doesNotMatch(script, /dns static add name="connectivitycheck/);
  assert.match(script, /protocol="tcp" dst-port="80" content="_204 HTTP\/" action="reject" reject-with="tcp-reset"/);
  assert.match(script, /dst-port="443" tls-host="www\.google\.com" action="reject"/);
  // Ajoutées APRÈS les accept → placées AVANT eux dans la chaîne.
  const acceptWg = lines.findIndex((l) => l.includes('dst-address-list="safelinkhub-walled-garden" action=accept'));
  const http = lines.findIndex((l) => l.includes('content="_204 HTTP/"'));
  assert.ok(http > acceptWg);
});

test("tunnelHub : hub VPS déduit de l'adresse tunnel du routeur", async () => {
  const { tunnelHub } = await import("./payment-lane");
  assert.equal(tunnelHub(["192.168.88.1/24", "10.66.0.37/24"]), "10.66.0.1");
  assert.equal(tunnelHub(["10.67.0.4/24"]), "10.67.0.1");
  assert.equal(tunnelHub(["10.0.2.1/24"]), null);
});

test("voie : réseau Apple autorisé en dur (✓ iOS même avec la sonde en cache)", () => {
  assert.deepEqual(APPLE_NETWORKS, ["17.0.0.0/8"]);
  const lines = paymentLaneScriptLines(["188.114.96.2"], "safelinkhub-walled-garden");
  assert.ok(lines.some((l) => l.includes('list="slh-paiement-ok" address=17.0.0.0/8')));
});
