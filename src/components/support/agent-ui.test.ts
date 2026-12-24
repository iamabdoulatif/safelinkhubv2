import assert from "node:assert/strict";
import { test } from "node:test";
import { etapeAgent, phrases } from "./agent-ui";

test("la réponse lue à voix haute ne contient ni Markdown ni adresse, et garde IP et versions entières", () => {
  assert.deepEqual(
    phrases("**Constaté** : le routeur 10.0.0.1 est en 7.24.4. Ouvrez /admin/router/abc-12 !\n\n- `hs1` relancé\n---\nVoir https://safelinkhub.io/admin?x=1", "la page indiquée"),
    ["Constaté :", "le routeur 10.0.0.1 est en 7.24.4.", "Ouvrez la page indiquée !", "- hs1 relancé", "Voir la page indiquée"],
  );
  assert.deepEqual(phrases("  \n", "x"), []);
});

test("une étape inconnue de l'écran reste lisible", () => {
  assert.equal(etapeAgent("fr", "observer_routeur", "GARE"), "Je lis le routeur en direct · GARE…");
  assert.equal(etapeAgent("en", "outil_nouveau"), "Thinking…");
});
