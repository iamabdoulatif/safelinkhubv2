import assert from "node:assert/strict";
import { test } from "node:test";
import { PAROLE_MAX_CHARS } from "@/lib/ai/parole";
import { blocs, etapeAgent, phrases } from "./agent-ui";

test("la réponse lue à voix haute ne contient ni Markdown ni adresse, et garde IP et versions entières", () => {
  assert.deepEqual(
    phrases("**Constaté** : le routeur 10.0.0.1 est en 7.24.4. Ouvrez /admin/router/abc-12 !\n\n- `hs1` relancé\n---\nVoir https://safelinkhub.io/admin?x=1", "la page indiquée"),
    ["Constaté :", "le routeur 10.0.0.1 est en 7.24.4.", "Ouvrez la page indiquée !", "hs1 relancé", "Voir la page indiquée"],
  );
  assert.deepEqual(phrases("  \n", "x"), []);
  assert.deepEqual(phrases("Total : 12 500 F CFA.", "x"), ["Total :", "12 500 francs CFA."]);
});

test("une étape inconnue de l'écran reste lisible", () => {
  assert.equal(etapeAgent("fr", "observer_routeur", "GARE"), "Je lis le routeur en direct · GARE…");
  assert.equal(etapeAgent("en", "outil_nouveau"), "Thinking…");
});

test("prises de parole : la première phrase part seule, aucune ne dépasse la limite du serveur", () => {
  assert.deepEqual(blocs(["Bonjour.", "Un.", "Deux."]), ["Bonjour.", "Un. Deux."]);
  const longue = "mot ".repeat(300).trim();
  const lus = blocs(["Début.", longue, "x".repeat(900)]);
  assert.ok(lus.every((b) => b.length > 0 && b.length <= PAROLE_MAX_CHARS));
  assert.equal(lus.join(" ").replace(/\s/g, ""), `Début.${longue}${"x".repeat(900)}`.replace(/\s/g, ""));
});
