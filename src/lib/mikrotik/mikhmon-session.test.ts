import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMikhmonConfigPhp,
  buildMikhmonResyncRos,
  escapeRosLiteral,
  mikhmonLegacyEncrypt,
  restartContainer,
  writeMikhmonSession,
} from "./mikhmon-session";

/* Ce que le routeur lira une fois les morceaux recollés : on rejoue ici le
   travail du bloc RouterOS (dé-échappement + concaténation) et on le compare au
   config.php que l'app écrit par l'API. Les deux chemins doivent produire le
   MÊME fichier — sinon MikHmon se comporte différemment selon qu'il a été posé
   par l'auto-setup ou par le script d'installation. */
function relitLesGlobales(bloc: string): Record<string, string> {
  const valeurs: Record<string, string> = {};
  for (const ligne of bloc.split("\n")) {
    const m = /^:global (slhCfg\w+) "(.*)"$/.exec(ligne);
    if (!m) continue;
    valeurs[m[1]] = m[2]
      .replace(/\\n/g, "\n")
      .replace(/\\\$/g, "$")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return valeurs;
}

describe("bloc RouterOS de resynchronisation MikHmon", () => {
  const bloc = buildMikhmonResyncRos("SafeLinkHub", "safelinkhub-api", "s3cr3t");
  const g = relitLesGlobales(bloc);

  it("recolle exactement le config.php de l'auto-setup", () => {
    const recolle = g.slhCfgH + g.slhCfgA + g.slhCfg1 + "COUZA-WIFI" + g.slhCfg2 + "10.0.0.1" + g.slhCfg3;
    assert.equal(
      recolle,
      buildMikhmonConfigPhp("SafeLinkHub", {
        ip: "11.11.11.1",
        user: "safelinkhub-api",
        pass: "s3cr3t",
        hotspot: "COUZA-WIFI",
        dns: "10.0.0.1",
        currency: "fcfa",
        autoload: 10,
        iface: 1,
        infolp: "",
        idle: "disable",
        livereport: "enable",
      }),
    );
  });

  it("isole la ligne des identifiants MikHmon, la seule à ne pas être réécrite", () => {
    // Elle voyage seule pour que le bloc puisse lui préférer celle du routeur :
    // l'exploitant a pu changer son mot de passe MikHmon.
    assert.match(g.slhCfgA, /^\$data\['mikhmon'\] = array \(/);
    assert.equal(g.slhCfgN, "$data['mikhmon']");
    assert.ok(!g.slhCfgH.includes("$data['mikhmon']"));
    assert.ok(!g.slhCfg1.includes("$data['mikhmon']"));
  });

  it("porte le mot de passe API dans le chiffre que MikHmon sait relire", () => {
    assert.ok(g.slhCfgH.includes(mikhmonLegacyEncrypt("s3cr3t")) || g.slhCfg1.includes(mikhmonLegacyEncrypt("s3cr3t")));
  });

  it("n'expose aucun $ ni \" nu à RouterOS", () => {
    // Un « $ » nu se ferait interpoler comme variable — le fichier écrit
    // arriverait amputé, et MikHmon ne démarrerait plus.
    for (const ligne of bloc.split("\n")) {
      const litteral = /^:global slhCfg\w+ "(.*)"$/.exec(ligne)?.[1];
      if (!litteral) continue;
      assert.ok(!/(^|[^\\])\$/.test(litteral), `« $ » non échappé dans : ${ligne}`);
      assert.ok(!/(^|[^\\])"/.test(litteral), `guillemet non échappé dans : ${ligne}`);
      assert.ok(!litteral.includes("\n"), "un saut de ligne réel casserait le littéral");
    }
  });

  it("échappe dans le bon ordre — l'antislash d'abord", () => {
    assert.equal(escapeRosLiteral('a\\b"c$d\ne'), 'a\\\\b\\"c\\$d\\ne');
  });
});

describe("restartContainer", () => {
  it("relance un conteneur lent à s'arrêter : un start envoyé trop tôt est perdu", async () => {
    // RouterOS met jusqu'à 10 s à arrêter php ; pendant ce temps il reste
    // « running » et ignore start.
    let stopping = 0;
    let running = true;
    const client = {
      async talk([cmd]: string[]) {
        if (cmd === "/container/stop") stopping = 4;
        if (cmd === "/container/start" && stopping === 0) running = true;
        if (cmd === "/container/print") {
          if (stopping > 0 && --stopping === 0) running = false;
          return [{ ".id": "*1", running: String(running) }];
        }
        return [];
      },
    };
    assert.equal(await restartContainer(client as never, "*1", { pollMs: 1 }), true);
    assert.equal(running, true);
  });

  it("insiste si le conteneur annonce « arrêté » avant de l'être vraiment", async () => {
    let starts = 0;
    let running = true;
    const client = {
      async talk([cmd]: string[]) {
        if (cmd === "/container/stop") running = false;
        if (cmd === "/container/start" && ++starts === 3) running = true;
        return cmd === "/container/print" ? [{ ".id": "*1", running: String(running) }] : [];
      },
    };
    assert.equal(await restartContainer(client as never, "*1", { pollMs: 1 }), true);
    assert.equal(starts, 3);
  });
});

describe("writeMikhmonSession", () => {
  it("prépare le dossier avant d'écrire, même si le fetch échoue (RouterOS 7.20)", async () => {
    const calls: string[][] = [];
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/tool/fetch") throw new Error("connection refused");
        return [];
      },
    };
    const r = await writeMikhmonSession(
      client as never,
      "flash/mikhmon-app",
      "SafeLinkHub",
      { ip: "11.11.11.1", user: "u", pass: "p", hotspot: "H", dns: "d", currency: "fcfa", autoload: 10, iface: 1, infolp: "", idle: "disable", livereport: "enable" },
      undefined,
    );
    assert.deepEqual(r, { ok: true });
    assert.deepEqual(calls.map((c) => c[0]), ["/tool/fetch", "/file/add"]);
    assert.ok(calls[0].includes("=dst-path=flash/mikhmon-app/src/src/include/.slh"));
  });
});
