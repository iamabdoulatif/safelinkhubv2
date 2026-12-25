import assert from "node:assert/strict";
import { test } from "node:test";
import { masquerSecrets, rappel, rappelAcquis } from "./memoire-texte";

test("un mot de passe tapé n'est pas retenu, la question reste lisible", () => {
  assert.equal(masquerSecrets("le mot de passe est Zk9!aa et ça bloque"), "le mot de passe est ••• et ça bloque");
  assert.equal(masquerSecrets("mdp: azerty12"), "mdp: •••");
  assert.equal(masquerSecrets("password = hunter2"), "password = •••");
  for (const t of ["Donne-moi le mot de passe de MIRADOR", "mot de passe oublié", "quel est le mot de passe WinBox ?"]) assert.equal(masquerSecrets(t), t);
});

test("rappel : le passé est daté, sans redire la conversation ouverte", () => {
  const e = (question: string, reponse: string) => ({ question, reponse, le: new Date("2026-12-20T10:05:00Z") });
  const texte = rappel([e("Pourquoi GARE est lent ?", "Le CPU est à 98 %."), e("Et PORT ?", "En ligne.")], ["Et PORT ?"]);
  assert.match(texte, /20 décembre.* — Question : Pourquoi GARE est lent \? — Ta réponse : Le CPU est à 98 %\./);
  assert.doesNotMatch(texte, /PORT/);
  assert.equal(rappel([e("Et PORT ?", "x")], ["Et PORT ?"]), "");
  assert.ok(rappel([e("a", "b".repeat(5000))], []).length < 1100);
});

test("apprentissages : listés, bornés, et jamais présentés comme un accord", () => {
  assert.equal(rappelAcquis([]), "");
  const texte = rappelAcquis(["Ne pas redémarrer GARE le soir", "x".repeat(900)]);
  assert.match(texte, /^- Ne pas redémarrer GARE le soir$/m);
  assert.match(texte, /ni l'accord exigé/);
  assert.ok(texte.length < 700);
});
