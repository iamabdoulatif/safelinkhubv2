import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { restartWedgedCloudMikhmon } from "./mikhmon-cloud";

/**
 * Chien de garde des panneaux MikHmon cloud. `php -S` est mono-thread : un appel
 * RouterOS bloqué fige l'unique worker et le conteneur, resté « Up », répond en
 * 504 (RUBEN-HSPT, ~22 h). Le garde-fou relance les conteneurs muets. Ce qui
 * doit tenir pour ne pas abîmer le parc :
 *   • ne relance QUE ce qui ne répond pas (idempotent) ;
 *   • sonde bornée dans le temps (pas de nouveau figeage) ;
 *   • sonde la RACINE (302 sans toucher au routeur) → pas de faux positif quand
 *     le routeur est hors ligne ;
 *   • ne lève jamais (best-effort dans le cron de santé).
 */
describe("restartWedgedCloudMikhmon", () => {
  it("relance le conteneur muet et renvoie son nom", async () => {
    const cmds: string[] = [];
    const run = async (command: string) => {
      cmds.push(command);
      // Le script shell décide lui-même qui relancer ; côté test on simule sa
      // sortie : un conteneur figé a été relancé.
      return "restarted slh-mikhmon-0edd74f1ca5a424091fd0545476b4e35\n";
    };
    const out = await restartWedgedCloudMikhmon(run);
    assert.deepEqual(out, ["slh-mikhmon-0edd74f1ca5a424091fd0545476b4e35"]);
    // Un seul aller-retour, et les garde-fous sont dans la commande.
    assert.equal(cmds.length, 1);
    const c = cmds[0];
    assert.match(c, /slh-mikhmon-/, "ne cible que les conteneurs cloud");
    assert.match(c, /-m 5\b/, "sonde bornée (pas de nouveau figeage)");
    assert.match(c, /127\.0\.0\.1:\$p\//, "sonde la racine locale");
    assert.match(c, /restart "\$c"/, "relance le conteneur");
    // Fiabilité : on relance d'après le CODE DE SORTIE de curl (répondu vs
    // figé), jamais d'après un texte « 000 » qu'un timeout double en « 000000 ».
    assert.match(c, /if curl -s -o \/dev\/null -m 5 "http:\/\/127\.0\.0\.1:\$p\/"; then :;/);
    assert.doesNotMatch(c, /= "000"/, "ne compare pas un texte de code fragile");
  });

  it("ne relance rien quand tout répond", async () => {
    const out = await restartWedgedCloudMikhmon(async () => "");
    assert.deepEqual(out, []);
  });

  it("ne lève jamais (best-effort)", async () => {
    const out = await restartWedgedCloudMikhmon(async () => {
      throw new Error("relais injoignable");
    });
    assert.deepEqual(out, []);
  });
});
