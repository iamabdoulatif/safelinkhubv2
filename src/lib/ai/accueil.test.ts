import assert from "node:assert/strict";
import { test } from "node:test";
import { relancesCompagnie, texteAccueil } from "./accueil";

const JOUR = 86_400_000;
const r = (nom: string, statut = "online", vuIlYaMs: number | null = 0) => ({ nom, statut, vuIlYaMs });

test("Noura ouvre sur ce qui demande une action, et jamais sur une vieille panne", () => {
  assert.match(texteAccueil([], "fr", 9), /^Bonjour ! .*premier MikroTik \?$/);
  assert.match(texteAccueil([r("GARE"), r("PORT")], "fr", 20), /^Bonsoir ! Vos 2 routeurs sont en ligne/);
  assert.match(texteAccueil([r("GARE")], "fr", 9), /Votre routeur est en ligne/);
  assert.match(texteAccueil([r("GARE"), r("PORT", "offline", JOUR)], "fr", 9), /1 de vos 2 routeurs est en ligne\. PORT ne répond plus/);
  assert.doesNotMatch(texteAccueil([r("GARE"), r("VIEUX", "offline", 40 * JOUR), r("NEUF", "offline", null)], "fr", 9), /VIEUX|NEUF/);
  const muets = ["A", "B", "C", "D", "E"].map((n) => r(n, "offline", JOUR));
  assert.match(texteAccueil([r("GARE"), ...muets], "fr", 9), /A, B et 3 autres ne répondent plus/);
  // Un routeur jamais installé n'est ni en ligne ni en panne.
  assert.match(texteAccueil([r("GARE"), r("ATTENTE", "pending", null)], "en", 9), /Your router is online/);
});

test("compagnie : le repas suit l'heure, puis ce qu'il fera ensuite", () => {
  assert.match(relancesCompagnie("fr", 8)[0], /ce matin/);
  assert.match(relancesCompagnie("fr", 13)[0], /ce midi/);
  assert.match(relancesCompagnie("fr", 20)[0], /ce soir/);
  assert.match(relancesCompagnie("fr", 20)[1], /voyage/);
});
