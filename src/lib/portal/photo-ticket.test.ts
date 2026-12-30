import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { codeDuQr, lirePhoto } from "./photo-ticket.ts";
import { imageAcceptee, MAX_IMAGE_CHARS } from "../ai/chat-request.ts";

const rep = (genre: string, codes: unknown, reponse = "") =>
  JSON.stringify({ genre, tickets: Array.isArray(codes) ? codes.map((code) => ({ code, mot_de_passe: "9931" })) : codes, reponse });

test("QR d'un ticket : le code seul ou l'adresse de connexion, rien d'autre", () => {
  assert.equal(codeDuQr(" ab12cd "), "ab12cd");
  assert.equal(codeDuQr("http://wifi.test/login?username=ab12cd&password=ab12cd"), "ab12cd");
  assert.equal(codeDuQr("https://pirate.test/"), "");
  assert.equal(codeDuQr("https://"), "");
  assert.equal(codeDuQr("WIFI:S:zone;T:WPA;P:secret;;"), "");
  // Ni compte d'itinérance, ni accès de paiement.
  assert.equal(codeDuQr("AA:BB:CC:DD:EE:FF"), "");
  assert.equal(codeDuQr("pay-aaaaaaaaaaaa"), "");
});

test("la réponse du modèle est une donnée : un seul code bien formé, sinon une phrase", () => {
  assert.deepEqual(lirePhoto(rep("ticket", ["ab7 KmQ2x"])), { code: "ab7KmQ2x" });
  assert.deepEqual(lirePhoto(rep("ticket", ["ab12", "ab12"])), { code: "ab12" });
  assert.match((lirePhoto(rep("ticket", ["aa11", "bb22"])) as { texte: string }).texte, /plusieurs/);
  // Un paiement n'est jamais jugé sur photo, quoi qu'en dise le modèle.
  const paiement = (lirePhoto(rep("paiement", ["ab12"], "Votre paiement a échoué, payez encore.")) as { texte: string }).texte;
  assert.match(paiement, /Ne payez pas une deuxième fois/);
  assert.doesNotMatch(paiement, /échoué/);
  for (const brut of ["", "null", "{", "[]", rep("ticket", []), rep("ticket", "ab12"), rep("ticket", ["a b<script>"]), rep("ticket", ["pay-aaaaaaaaaaaa"]), rep("illisible", ["ab12"]), rep("autre", []), JSON.stringify({ genre: "ticket", tickets: [null, 3] })]) {
    assert.match((lirePhoto(brut) as { texte: string }).texte, /n'arrive pas à lire/, brut);
  }
  assert.deepEqual(lirePhoto(rep("autre", ["ab12"], "Allez sur https://pirate.test puis **touchez**.")), { texte: "Allez sur  puis touchez." });
});

test("photo reçue : format et taille bornés", () => {
  assert.ok(imageAcceptee("data:image/jpeg;base64,AAAA"));
  for (const non of [undefined, 3, "https://x.test/a.jpg", "data:image/svg+xml;base64,AAAA", `data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_CHARS)}`]) assert.ok(!imageAcceptee(non));
});

test("la route photo lit seulement : ni routeur, ni base, ni journal de la photo", async () => {
  const route = await readFile("src/app/api/portal/[slug]/noura/photo/route.ts", "utf8");
  assert.match(route, /enforcePublicSubmissionRateLimit\("portal_photo"\)/);
  assert.doesNotMatch(route, /debloquer|verifierTicket|getDb|\.insert\(|mikrotik/);
  assert.doesNotMatch(route, /console\.\w+\([^)]*image/);
});
