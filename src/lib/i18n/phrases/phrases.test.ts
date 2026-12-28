import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { phrasesEn } from "./en";
import { createTr, trDuration } from "./translate";

const en = createTr(phrasesEn, "en");

test("le français est rendu tel quel, trous remplis", () => {
  const fr = createTr(null, "fr");
  assert.equal(fr("Étape {0} sur {1}", [2, 8]), "Étape 2 sur 8");
  assert.equal(fr(null), "");
  assert.equal(fr.locale, "fr-FR");
});

test("phrase exacte, espaces gardés, repli sur le français", () => {
  assert.equal(en(" sur "), " on ");
  assert.equal(en("Étape {0} sur {1}", [2, 8]), "Step 2 of 8");
  assert.equal(en("Phrase jamais traduite"), "Phrase jamais traduite");
});

test("un message du serveur déjà rempli retrouve son modèle, et garde ses valeurs", () => {
  assert.equal(en("ether1, ether2 reçoit internet et ne peut pas servir aux clients."), "ether1, ether2 receives internet and cannot serve customers.");
  assert.equal(en("Le routeur ne répond pas : délai dépassé."), "The router is not responding: timed out.");
  assert.equal(en("Manque en HTTP : a.ci. Le correctif remet la liste au complet, une seule entrée par règle, sans toucher à vos entrées manuelles."), "Missing over HTTP: a.ci. The fix completes the list again, one entry per rule, without touching the entries you added by hand.");
  assert.equal(en("HSPT-SIEGE"), "HSPT-SIEGE");
  assert.equal(en(", mot de passe"), ", password");
  assert.ok(en(" : appuyer sur le bouton reset/mode de l'appareil, ou le débrancher/rebrancher, dans les 10 minutes suivant la demande. Aucun script — le nôtre ou un autre — ne peut contourner cette étape ; c'est une protection volontaire de MikroTik contre un déverrouillage à distance non autorisé.").startsWith(": press"));
});

test("la durée d'un forfait se traduit, le prix et la variante restent", () => {
  assert.equal(trDuration(en, "1 mois — 5 000 XOF"), "1 month — 5 000 XOF");
  assert.equal(trDuration(en, "2 jours TV — 500 XOF"), "2 days TV — 500 XOF");
});

test("chaque trou de l'anglais existe dans la phrase française", () => {
  for (const [fr, text] of Object.entries(phrasesEn))
    for (const hole of text.match(/\{\d\}/g) ?? []) assert.ok(fr.includes(hole), `${hole} absent de « ${fr} »`);
});

test("chaque phrase des écrans traduits a son anglais", () => {
  const dirs = ["src/app/admin/router/[id]", "src/app/admin/atelier/assistant", "src/app/admin/settings/router-setup", "src/app/admin/settings/router-setup/telephone", "src/components/mikrotik", "src/app/admin/agent", "src/app/admin/packages", "src/app/admin/vouchers"];
  const missing: string[] = [];
  for (const dir of dirs)
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test.")))
      for (const [, raw] of readFileSync(`${dir}/${file}`, "utf8").matchAll(/\btr\(\s*("(?:[^"\\]|\\.)*")/g)) {
        const key = (JSON.parse(raw) as string).trim().replace(/\s+/g, " ");
        if (/\p{L}{2}/u.test(key) && !Object.hasOwn(phrasesEn, key)) missing.push(`${file} : ${key}`);
      }
  assert.deepEqual(missing, []);
});
