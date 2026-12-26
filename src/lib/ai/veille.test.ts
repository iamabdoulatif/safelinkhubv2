import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MIGRATIONS } from "@/lib/db/migrations";
import { ajouterPoints, chuteGenerale, fichesPour, GENRES, lireAvis, observer, SUIVI_VIDE, type Genre, type Mesure, type Suivi } from "./veille";

const T0 = Date.UTC(2026, 11, 26, 8);
const MIN = 60_000;
const mesure = (min: number, m: Partial<Mesure> = {}): [Mesure, number] => {
  const lu = T0 + min * MIN;
  return [{ enLigne: true, lu, vu: lu, allumeSecondes: 86_400 + min * 60, cpu: 10, memoire: 40, mikhmonArrete: false, ...m }, lu];
};
const derouler = (...pas: [Mesure, number][]) => {
  let suivi: Suivi = SUIVI_VIDE;
  let genres: Genre[] = [];
  for (const [m, t] of pas) {
    const vu = observer(suivi, m, t);
    suivi = vu.suivi;
    genres = vu.constats.map((c) => c.genre);
  }
  return genres;
};

test("un routeur sain, un pic ou une coupure courte n'ouvrent rien", () => {
  assert.deepEqual(derouler(mesure(0), mesure(5), mesure(10)), []);
  assert.deepEqual(derouler(mesure(0, { cpu: 99 }), mesure(5, { cpu: 99 }), mesure(10, { cpu: 20 })), []);
  assert.deepEqual(derouler(mesure(0), mesure(5, { enLigne: false, vu: T0 })), []);
  assert.deepEqual(derouler(mesure(5, { enLigne: false, vu: null })), [], "jamais vu en ligne");
});

test("trois relevés de suite, et un relevé relu ne compte pas deux fois", () => {
  const haut = { cpu: 97, memoire: 95, mikhmonArrete: true };
  assert.deepEqual(derouler(mesure(0, haut), mesure(5, haut), mesure(10, haut)), ["processeur", "memoire", "mikhmon"]);
  assert.deepEqual(derouler(mesure(0, haut), mesure(0, haut), mesure(0, haut)), []);
});

test("redémarrages répétés : vus par l'uptime, sans doubler en coupures", () => {
  const pas = [mesure(0), mesure(30, { allumeSecondes: 60 }), mesure(60, { enLigne: false }), mesure(65, { allumeSecondes: 60 }), mesure(120, { allumeSecondes: 60 })];
  assert.deepEqual(derouler(...pas), ["redemarrages"]);
  assert.deepEqual(derouler(...pas, mesure(120 + 25 * 60, { allumeSecondes: 25 * 3600 })), [], "oubliés après 24 h");
  assert.deepEqual(derouler(mesure(0), mesure(5, { allumeSecondes: 86_400 + 320 })), [], "quelques secondes d'écart ne sont pas un redémarrage");
});

test("liaison perdue trois fois sans redémarrage", () => {
  const off = (min: number) => mesure(min, { enLigne: false, vu: T0 + min * MIN });
  assert.deepEqual(derouler(mesure(0), off(5), mesure(10), off(15), mesure(20), off(25), mesure(30)), ["coupures"]);
  assert.deepEqual(derouler(mesure(0), mesure(20, { enLigne: false, vu: T0 })), ["hors_ligne"]);
});

test("le relais tombé n'est pas une panne de tous les routeurs", () => {
  assert.ok(chuteGenerale(40, 30));
  assert.ok(!chuteGenerale(40, 4));
  assert.ok(!chuteGenerale(3, 3), "petit parc : on prévient");
});

const avis = { cause: "Mémoire pleine", preuves: ["95 % utilisée"], confiance: "forte", gravite: "moyenne", geste: "Nettoyer", correctif: "tickets-expires" };
test("l'avis de l'IA est vérifié champ par champ", () => {
  assert.deepEqual(lireAvis(avis, "memoire"), avis);
  assert.equal(lireAvis({ ...avis, correctif: "wifi" }, "memoire")?.correctif, null, "correctif hors liste");
  assert.equal(lireAvis(avis, "hors_ligne")?.correctif, null, "aucun correctif à distance sur un routeur muet");
  assert.equal(lireAvis({ ...avis, preuves: ["a", "b", "c", "d", 5] }, "memoire")?.preuves.length, 3);
  const sale = lireAvis({ ...avis, cause: "Voir https://piege.test <b>password=abc</b> 41.202.10.3" }, "memoire")?.cause ?? "";
  assert.doesNotMatch(sale, /piege|abc|41\.202|</);
  for (const faux of [null, "texte", {}, { ...avis, cause: "" }, { ...avis, confiance: "sûre" }, { ...avis, gravite: undefined }]) assert.equal(lireAvis(faux, "memoire"), null);
});

test("chaque genre a ses fiches de dépannage", () => {
  for (const g of Object.keys(GENRES) as Genre[]) assert.ok(fichesPour(g).length > 200, g);
});

test("l'accueil ajoute les points et change la question", () => {
  const bonjour = "Bonjour ! Vos 3 routeurs sont en ligne. Que puis-je faire pour vous ?";
  assert.equal(ajouterPoints(bonjour, [{ nom: "GARE", genre: "hors_ligne" }], "fr"), bonjour);
  assert.equal(ajouterPoints(bonjour, [{ nom: "GARE", genre: "memoire" }], "fr"), "Bonjour ! Vos 3 routeurs sont en ligne. J'ai aussi remarqué ceci : GARE manque de mémoire. On regarde ensemble ?");
  assert.match(ajouterPoints(bonjour, Array.from({ length: 5 }, () => ({ nom: "A", genre: "memoire" as const })), "fr"), /et 2 autres\. On/);
});

test("le workflow n8n : ni secret, ni accès routeur, désactivé, et le même jeton partout", () => {
  const brut = readFileSync("docs/n8n/noura-workflow.json", "utf8");
  const wf = JSON.parse(brut) as { active: boolean; nodes: { type: string; parameters: { url?: string } }[] };
  assert.equal(wf.active, false);
  assert.doesNotMatch(brut, /Bearer [A-Za-z0-9]{12}|ssh/i);
  assert.deepEqual([...new Set(wf.nodes.flatMap((n) => n.parameters.url ?? []))].sort(), ["http://slh-app:3000/api/internal/n8n/noura", "https://api.mistral.ai/v1/chat/completions"]);
});

test("migration et miroir identiques", () => {
  const miroir = readFileSync("scripts/create-noura-incidents.sql", "utf8").split("\n").slice(1).join("\n").trim();
  assert.equal(MIGRATIONS.find((m) => m.id === "0056_noura_incidents")?.sql, miroir);
});
