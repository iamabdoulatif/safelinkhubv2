import assert from "node:assert/strict";
import { test } from "node:test";
import { PAROLE_MAX_CHARS } from "@/lib/ai/parole";
import { blocs, etapeAgent, guetteur, phrases } from "./agent-ui";

test("la réponse lue à voix haute ne contient ni Markdown ni adresse, et garde IP et versions entières", () => {
  assert.deepEqual(
    phrases("**Constaté** : le routeur 10.0.0.1 est en 7.24.4. Ouvrez /admin/router/abc-12 !\n\n- `hs1` relancé\n---\nVoir https://safelinkhub.io/admin?x=1", "la page indiquée"),
    ["Constaté :", "le routeur 10.0.0.1 est en 7.24.4.", "Ouvrez la page indiquée !", "hs1 relancé", "Voir la page indiquée"],
  );
  assert.deepEqual(phrases("  \n", "x"), []);
  assert.deepEqual(phrases("Total : 12 500 F CFA.", "x"), ["Total :", "12 500 francs CFA."]);
});

test("une étape inconnue de l'écran reste lisible", () => {
  assert.equal(etapeAgent("fr", "observer_routeur", "GARE"), "Je lis le routeur en direct · GARE");
  assert.equal(etapeAgent("en", "outil_nouveau"), "Thinking");
});

test("prises de parole : la première phrase part seule, aucune ne dépasse la limite du serveur", () => {
  assert.deepEqual(blocs(["Bonjour.", "Un.", "Deux."]), ["Bonjour.", "Un. Deux."]);
  const longue = "mot ".repeat(300).trim();
  const lus = blocs(["Début.", longue, "x".repeat(900)]);
  assert.ok(lus.every((b) => b.length > 0 && b.length <= PAROLE_MAX_CHARS));
  assert.equal(lus.join(" ").replace(/\s/g, ""), `Début.${longue}${"x".repeat(900)}`.replace(/\s/g, ""));
});

/** Niveaux du micro, un tous les 50 ms : rend le premier verdict définitif et l'instant où il tombe. */
function ecouter(niveaux: number[]) {
  const entendre = guetteur();
  for (let i = 0; i < niveaux.length; i++) {
    const vu = entendre(niveaux[i]);
    if (vu === "fini" || vu === "personne") return { vu, ms: (i + 1) * 50 };
  }
  return { vu: "encore", ms: niveaux.length * 50 };
}
const pendant = (ms: number, niveau: number | ((i: number) => number)) =>
  Array.from({ length: ms / 50 }, (_, i) => (typeof niveau === "number" ? niveau : niveau(i)));
/** Une voix : des syllabes fortes, un creux de temps en temps. */
const voix = (ms: number, fort = 0.12, creux = 0.004) => pendant(ms, (i) => (i % 6 === 5 ? creux : fort));

test("mains libres : la question part quand on se tait, pas pendant une hésitation", () => {
  const phrase = [...pendant(500, 0.004), ...voix(2000), ...pendant(900, 0.004), ...voix(1000), ...pendant(3000, 0.004)];
  const { vu, ms } = ecouter(phrase);
  assert.equal(vu, "fini");
  assert.ok(ms > 4400 && ms < 6200, `${ms}`);
});

test("mains libres : silence, ventilateur ou porte qui claque ne sont pas une question", () => {
  assert.deepEqual(ecouter(pendant(20_000, 0.003)), { vu: "personne", ms: 12_000 });
  assert.equal(ecouter(pendant(20_000, 0.018)).vu, "personne");
  assert.equal(ecouter([...pendant(2000, 0.003), ...pendant(100, 0.4), ...pendant(18_000, 0.003)]).vu, "personne");
  // Voix au-dessus d'un ventilateur : entendue, et sa fin aussi.
  assert.equal(ecouter([...pendant(1000, 0.018), ...voix(1500, 0.15, 0.018), ...pendant(3000, 0.018)]).vu, "fini");
});
