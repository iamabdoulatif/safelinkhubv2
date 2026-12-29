import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { juger, reconnaitreModele } from "./modeles-mikrotik";

const lecture = { texte_lu: "", forme: "tour debout", couleurs: "blanc, flanc vert", antennes: 0, prises_reseau: 4, signes: "", modele: "hAP ax lite", second: "aucun", certitude: "sûr" };

test("un modèle sans sosie est nommé seul", () => {
  const r = juger(lecture);
  assert.equal(r.modele, "hAP ax lite");
  assert.deepEqual(r.aussi_possibles, []);
  assert.equal(r.certain, true);
  assert.equal(r.ce_qui_tranche, "");
  assert.match(r.vu, /flanc vert.*4 prises/);
});

test("deux coques identiques : jamais une certitude, même s'il se dit sûr", () => {
  const ax3 = juger({ ...lecture, modele: "hAP ax3", texte_lu: "hAP ax³" });
  assert.deepEqual(ax3.aussi_possibles, ["hAP ac3"]);
  assert.equal(ax3.certain, false);
  assert.match(ax3.ce_qui_tranche, /USB/);
  assert.deepEqual(juger({ ...lecture, modele: "hAP ac2" }).aussi_possibles, ["hAP ax2", "hAP ac lite TC", "hAP be3 Media"]);
  assert.deepEqual(juger({ ...lecture, modele: "hAP ax2", texte_lu: "hAP ax²" }).aussi_possibles, []);
});

test("son hésitation est gardée, un nom hors liste ne passe pas", () => {
  assert.deepEqual(juger({ ...lecture, modele: "RB5009", second: "RB4011 sans Wi-Fi" }).aussi_possibles, ["RB4011 sans Wi-Fi"]);
  assert.equal(juger({ ...lecture, modele: "autre" }).modele, null);
  assert.equal(juger({ ...lecture, modele: "TP-Link" }).modele, null);
});

test("les deux planches partent avec la photo, en dernier", async (t) => {
  assert.ok(existsSync("public/mikrotik/planche-a.webp") && existsSync("public/mikrotik/planche-b.webp"));
  let envoye: { messages: { content: { type: string; image_url?: string }[] }[] } | undefined;
  t.mock.method(globalThis, "fetch", async (_u: string, o: { body: string }) => {
    envoye = JSON.parse(o.body);
    return Response.json({ choices: [{ message: { content: JSON.stringify(lecture) } }] });
  });
  assert.equal((await reconnaitreModele("data:image/jpeg;base64,AAAA")).modele, "hAP ax lite");
  const images = envoye!.messages[1].content.filter((c) => c.type === "image_url").map((c) => c.image_url!);
  assert.equal(images.length, 3);
  assert.match(images[0], /^data:image\/webp;base64,/);
  assert.equal(images[2], "data:image/jpeg;base64,AAAA");
});

test("le grand modèle ne finit pas : le secours répond, sans certitude", async (t) => {
  const modeles: string[] = [];
  t.mock.method(globalThis, "fetch", async (_u: string, o: { body: string }) => {
    modeles.push(JSON.parse(o.body).model);
    return Response.json({ choices: [{ message: { content: modeles.length === 1 ? "" : JSON.stringify(lecture) } }] });
  });
  const r = await reconnaitreModele("data:image/jpeg;base64,AAAA");
  assert.deepEqual(modeles, ["mistral-large-latest", "mistral-medium-latest"]);
  assert.equal(r.modele, "hAP ax lite");
  assert.equal(r.certain, false);
  assert.match(r.ce_qui_tranche, /étiquette/);
});
