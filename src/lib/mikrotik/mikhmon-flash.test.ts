import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { migrateMikhmonToFlash, isBrokenMikhmonContainer, repairBrokenMikhmonContainer, readdMikhmonContainer, pullTmpDir, MIKHMON_DOCKERHUB_IMAGE } from "./mikhmon-flash";

/** Routeur simulé : un seul conteneur MikHmon, qui démarre au premier essai. */
function routerWithContainer(rootDir: string) {
  const calls: string[][] = [];
  let removed = false;
  const client = {
    async talk(words: string[]) {
      calls.push(words);
      if (words[0] === "/container/print") {
        if (removed) {
          return [
            { ".id": "*2", name: "mikhmon", "root-dir": rootDir, "remote-image": "img:1", interface: "MIKHMON", status: "running" },
          ];
        }
        return [
          { ".id": "*1", name: "mikhmon", "root-dir": rootDir, "remote-image": "img:1", interface: "MIKHMON", status: "stopped" },
        ];
      }
      if (words[0] === "/container/remove") removed = true;
      return [] as Record<string, string>[];
    },
  };
  return { calls, client };
}

describe("réinstallation du conteneur MikHmon", () => {
  it("relance un conteneur persistant arrêté et le rend persistant au reboot", async () => {
    const calls: string[][] = [];
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") {
          return [{ ".id": "*1", name: "mikhmon", "root-dir": "usb1/mikhmon-app", "remote-image": "img:1", interface: "MIKHMON", status: "stopped" }];
        }
        return [] as Record<string, string>[];
      },
    };

    const log: string[] = [];
    const result = await repairBrokenMikhmonContainer(client as never, log);

    assert.deepEqual(result, { repaired: true, reason: "conteneur arrêté relancé" });
    assert.ok(calls.some((w) => w[0] === "/container/set" && w.includes("=start-on-boot=yes")));
    assert.ok(calls.some((w) => w[0] === "/container/start" && w.includes("=numbers=*1")));
    assert.match(log[0] ?? "", /AUTO-DÉMARRAGE/);
  });

  it("refuse de toucher un conteneur persistant sans force", async () => {
    const { calls, client } = routerWithContainer("usb1/mikhmon");
    const result = await migrateMikhmonToFlash(client as never, { pollMs: 1 });
    assert.equal(result.status, "already-persistent");
    assert.equal(calls.filter((w) => w[0] === "/container/remove").length, 0);
  });

  it("réinstalle SUR PLACE : un conteneur USB reste sur l'USB", async () => {
    // Le recréer sur la flash interne casserait les boards dont elle est trop
    // petite — hAP ax³, Chateau PRO ax, L009 — qui ont justement besoin de la clé.
    const { calls, client } = routerWithContainer("usb1/mikhmon");
    const result = await migrateMikhmonToFlash(client as never, { force: true, pollMs: 1 });

    assert.equal(result.status, "migrated");
    const add = calls.find((w) => w[0] === "/container/add");
    assert.ok(add, "le conteneur doit être recréé");
    assert.ok(add.includes("=root-dir=usb1/mikhmon"), `emplacement conservé, vu : ${add.join(" ")}`);
    assert.ok(!add.includes("=root-dir=flash/mikhmon-app"));
    // Même interface et même image que l'original.
    assert.ok(add.includes("=interface=MIKHMON"));
    assert.ok(add.includes("=remote-image=img:1"));
  });

  it("migre bien vers la flash un conteneur resté en RAM", async () => {
    const { calls, client } = routerWithContainer("tmp/mikhmon");
    const result = await migrateMikhmonToFlash(client as never, { pollMs: 1 });
    assert.equal(result.status, "migrated");
    const add = calls.find((w) => w[0] === "/container/add");
    assert.ok(add?.includes("=root-dir=flash/mikhmon-app"));
  });

  it("démarre le conteneur réinstallé même sans champ « status » (RouterOS 7.20+)", async () => {
    let added = false;
    let starts = 0;
    const client = {
      async talk([cmd]: string[]) {
        if (cmd === "/container/add") added = true;
        // Le premier start part pendant l'extraction : RouterOS l'ignore.
        if (cmd === "/container/start" && added) starts++;
        if (cmd !== "/container/print") return [];
        const running = starts >= 2;
        return [{ ".id": added ? "*2" : "*1", name: "mikhmon", "root-dir": "flash/mikhmon-app", "remote-image": "img:1", running: String(running), stopped: String(!running) }];
      },
    };
    const result = await migrateMikhmonToFlash(client as never, { force: true, pollMs: 1 });
    assert.equal(result.status, "migrated");
  });

  it("dit clairement qu'il n'y a rien à réinstaller", async () => {
    const client = { async talk() { return [] as Record<string, string>[]; } };
    const result = await migrateMikhmonToFlash(client as never, { force: true, pollMs: 1 });
    assert.equal(result.status, "no-container");
  });

  it("pose les COUCHES sur le même stockage que le conteneur", async () => {
    // Le défaut de HSPT-TOFESSO (L009, 128 Mo de flash) : conteneur sur la clé,
    // couches sur la flash interne. L'extraction remplissait la flash et
    // échouait — « DOWNLOAD/EXTRACT FAILED », puis « rebooted during
    // download/extract, need repull » à chaque redémarrage.
    const { calls, client } = routerWithContainer("usb1/mikhmon-app");
    await migrateMikhmonToFlash(client as never, { force: true, pollMs: 1 });

    const config = calls.find((w) => w[0] === "/container/config/set");
    assert.ok(config, "la configuration du moteur doit être posée");
    assert.ok(
      config.includes("=layer-dir=usb1/mikhmon-layers"),
      `couches sur la clé, vu : ${config.join(" ")}`,
    );
    assert.ok(!config.includes("=layer-dir=flash/mikhmon-layers"));
  });

  it("garde les couches sur la flash quand le conteneur y va", async () => {
    const { calls, client } = routerWithContainer("tmp/mikhmon");
    await migrateMikhmonToFlash(client as never, { pollMs: 1 });
    const config = calls.find((w) => w[0] === "/container/config/set");
    assert.ok(config?.includes("=layer-dir=flash/mikhmon-layers"));
  });

  it("dit « téléchargement en cours » au lieu d'annoncer un échec", async () => {
    // Le re-pull dure 1 à 3 min ; l'action l'attend 45 s au plus. Ne pas être
    // encore démarré n'est PAS une panne — l'annoncer comme telle enverrait
    // l'exploitant chercher un problème inexistant.
    const client = {
      async talk(words: string[]) {
        if (words[0] === "/container/print") {
          return [
            { ".id": "*1", name: "mikhmon", "root-dir": "usb1/mikhmon-app", "remote-image": "img:1", interface: "MIKHMON", status: "extracting" },
          ];
        }
        return [] as Record<string, string>[];
      },
    };
    const result = await migrateMikhmonToFlash(client as never, {
      force: true,
      pollMs: 1,
      maxWaitMs: 5,
    });
    assert.equal(result.status, "pulling");
    assert.match(result.message, /télécharge l'image/);
  });

  it("ne juge cassé QUE ce qui l'est vraiment", () => {
    const running = { name: "mikhmon", "root-dir": "usb1/mikhmon-app", running: "true" };
    const stoppedOk = { name: "mikhmon", "root-dir": "usb1/mikhmon-app", status: "stopped" };
    const failed = { name: "mikhmon", "root-dir": "usb1/mikhmon-app", status: "error: need repull" };
    const mismatch = { name: "mikhmon", "root-dir": "usb1/mikhmon-app", status: "stopped" };

    // Un conteneur qui tourne n'est JAMAIS touché, même mal rangé.
    assert.equal(isBrokenMikhmonContainer(running, "flash/mikhmon-layers"), false);
    // Arrêté mais cohérent : l'exploitant a pu l'arrêter exprès.
    assert.equal(isBrokenMikhmonContainer(stoppedOk, "usb1/mikhmon-layers"), false);
    // RouterOS annonce lui-même l'échec.
    assert.equal(isBrokenMikhmonContainer(failed, "usb1/mikhmon-layers"), true);
    // Couches ailleurs que le conteneur : le cas HSPT-TOFESSO.
    assert.equal(isBrokenMikhmonContainer(mismatch, "flash/mikhmon-layers"), true);
    // Sans information de config, on ne conclut pas.
    assert.equal(isBrokenMikhmonContainer(stoppedOk, undefined), false);
  });

  it("mémoire interne : un arrêt ne détruit JAMAIS le conteneur ni sa session", async () => {
    // HOTSPOT-BAMBAWY, 10/12/2026 : root-dir « /mikhmon-app », couches dans
    // « mikhmon-layers » — même mémoire, mais jugées sur deux stockages. MikHmon
    // était supprimé puis recréé à chaque synchronisation.
    const row = { ".id": "*1", name: "mikhmon", "root-dir": "/mikhmon-app", "remote-image": "img:1", running: "false" };
    for (const layers of ["mikhmon-layers", "/mikhmon-layers", "flash/mikhmon-layers"]) {
      assert.equal(isBrokenMikhmonContainer(row, layers), false, layers);
      const calls: string[][] = [];
      const client = {
        async talk(words: string[]) {
          calls.push(words);
          if (words[0] === "/container/print") return [row];
          if (words[0] === "/container/config/print") return [{ "layer-dir": layers }];
          return [] as Record<string, string>[];
        },
      };
      const res = await repairBrokenMikhmonContainer(client as never);
      assert.equal(res.recreated ?? false, false);
      assert.ok(calls.some((w) => w[0] === "/container/start"));
      assert.ok(!calls.some((w) => w[0] === "/container/remove"), "conteneur détruit");
    }
    // Une clé USB dont les couches sont restées en interne : toujours cassé.
    assert.equal(isBrokenMikhmonContainer({ "root-dir": "usb1/mikhmon-app" }, "mikhmon-layers"), true);
  });

  it("re-création trop récente : on ne recommence pas", async () => {
    const calls: string[][] = [];
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") return [{ ".id": "*1", name: "mikhmon", "root-dir": "usb1/m", "download/extract failed": "true" }];
        return [] as Record<string, string>[];
      },
    };
    const res = await repairBrokenMikhmonContainer(client as never, undefined, false);
    assert.equal(res.repaired, false);
    assert.ok(!calls.some((w) => w[0] === "/container/remove"));
  });

  it("la réparation cesse d'elle-même une fois le stockage aligné", () => {
    // Après une réinstallation réussie, layer-dir suit le conteneur : la
    // détection redevient fausse et le balayage ne boucle pas.
    const after = { name: "mikhmon", "root-dir": "usb1/mikhmon-app", status: "stopped" };
    assert.equal(isBrokenMikhmonContainer(after, "usb1/mikhmon-layers"), false);
  });
});

describe("mise à jour d'image du parc (opts.image)", () => {
  /** Routeur dont l'add peut être refusé pour certaines images. */
  function routerRefusing(refused: string[]) {
    const calls: string[][] = [];
    let current: Record<string, string> | null = {
      ".id": "*1", name: "mikhmon-sf-v1:latest", "root-dir": "flash/mikhmon-app",
      "remote-image": "latif225/mikhmon-sf-v1:latest", interface: "veth-mk", status: "stopped",
    };
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") return current ? [current] : [];
        if (words[0] === "/container/remove") current = null;
        if (words[0] === "/container/add") {
          const img = words.find((w) => w.startsWith("=remote-image="))!.slice(14);
          if (refused.includes(img)) throw new Error("failure: could not add");
          const name = words.find((w) => w.startsWith("=name="))!.slice(6);
          current = { ".id": "*2", name, "root-dir": "flash/mikhmon-app", "remote-image": img, interface: "veth-mk", status: "running" };
        }
        return [] as Record<string, string>[];
      },
    };
    return { calls, client, current: () => current };
  }
  const UI2 = "ghcr.io/iamabdoulatif/mikhmon-v7:ui-2";

  it("recrée sur l'image demandée, avec l'interface du conteneur d'origine", async () => {
    const r = routerRefusing([]);
    const res = await migrateMikhmonToFlash(r.client as never, { force: true, image: UI2, pollMs: 1, maxWaitMs: 5 });
    assert.equal(res.status, "migrated");
    assert.equal(r.current()?.["remote-image"], UI2);
    assert.equal(r.current()?.name, "mikhmon-v7:ui-2");
    const add = r.calls.find((w) => w[0] === "/container/add")!;
    assert.ok(add.includes("=interface=veth-mk"), "interface d'origine perdue");
  });

  it("root-dir sans préfixe de stockage : le layer-dir n'est PAS déplacé dans le root-dir", async () => {
    const calls: string[][] = [];
    let current: Record<string, string> | null = {
      ".id": "*1", name: "mikhmon-sf-v1:latest", "root-dir": "mikhmon-app",
      "remote-image": "latif225/mikhmon-sf-v1:latest", interface: "MIKHMON", status: "stopped",
    };
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") return current ? [current] : [];
        if (words[0] === "/container/remove") current = null;
        if (words[0] === "/container/add") current = { ".id": "*2", name: "x", "root-dir": "mikhmon-app", "remote-image": "y", status: "running" };
        return [] as Record<string, string>[];
      },
    };
    await migrateMikhmonToFlash(client as never, { force: true, image: UI2, pollMs: 1, maxWaitMs: 5 });
    const cfg = calls.find((w) => w[0] === "/container/config/set")!;
    assert.ok(!cfg.some((w) => w.startsWith("=layer-dir=")), `layer-dir posé : ${cfg.join(" ")}`);
  });

  it("add refusé : l'ancienne image est remise et démarrée, jamais de routeur sans MikHmon", async () => {
    const r = routerRefusing([UI2]);
    const res = await migrateMikhmonToFlash(r.client as never, { force: true, image: UI2, pollMs: 1, maxWaitMs: 5 });
    assert.equal(res.status, "failed");
    assert.match(res.message, /ancienne image latif225\/mikhmon-sf-v1:latest remise/);
    assert.equal(r.current()?.["remote-image"], "latif225/mikhmon-sf-v1:latest");
    assert.ok(r.calls.some((w) => w[0] === "/container/start" && w.includes("=numbers=*2")));
  });
});

describe("readdMikhmonContainer (conteneur disparu)", () => {
  function emptyRouter(dirs: string[], existing: Record<string, string> | null = null) {
    const calls: string[][] = [];
    let current = existing;
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") return current ? [current] : [];
        if (words[0] === "/file/print") return dirs.map((name) => ({ name, type: "directory" }));
        if (words[0] === "/container/add") {
          const get = (k: string) => words.find((w) => w.startsWith(`=${k}=`))!.slice(k.length + 2);
          current = { ".id": "*9", name: get("name"), "root-dir": get("root-dir"), "remote-image": get("remote-image"), status: "running" };
        }
        return [] as Record<string, string>[];
      },
    };
    return { calls, client, current: () => current };
  }
  const IMG = "ghcr.io/iamabdoulatif/mikhmon-v7:prix-corrige";

  it("reprend le dossier MikHmon resté sur le routeur, interface MIKHMON, sans layer-dir si pas de préfixe", async () => {
    const r = emptyRouter(["skins", "mikhmon-app", "pub"]);
    const res = await readdMikhmonContainer(r.client as never, { image: IMG, pollMs: 1, maxWaitMs: 5 });
    assert.equal(res.status, "migrated");
    assert.equal(r.current()?.["root-dir"], "mikhmon-app");
    const add = r.calls.find((w) => w[0] === "/container/add")!;
    assert.ok(add.includes("=interface=MIKHMON"));
    const cfg = r.calls.find((w) => w[0] === "/container/config/set")!;
    assert.ok(!cfg.some((w) => w.startsWith("=layer-dir=")));
  });

  it("root-dir connu (usb1/mikhmon-app) : couches sur usb1", async () => {
    const r = emptyRouter([]);
    await readdMikhmonContainer(r.client as never, { image: IMG, rootDir: "/usb1/mikhmon-app", pollMs: 1, maxWaitMs: 5 });
    assert.equal(r.current()?.["root-dir"], "usb1/mikhmon-app");
    assert.ok(r.calls.find((w) => w[0] === "/container/config/set")!.includes("=layer-dir=usb1/mikhmon-layers"));
  });

  it("ne crée rien si un conteneur MikHmon existe déjà", async () => {
    const r = emptyRouter([], { ".id": "*1", name: "mikhmon", "root-dir": "flash/mikhmon-app", status: "running" });
    const res = await readdMikhmonContainer(r.client as never, { image: IMG, pollMs: 1, maxWaitMs: 5 });
    assert.equal(res.status, "failed");
    assert.equal(r.calls.filter((w) => w[0] === "/container/add").length, 0);
  });
});

describe("échec de téléchargement (RouterOS sans champ status)", () => {
  const failedRow = {
    ".id": "*3", name: "mikhmon-v7:ui-2", "remote-image": "ghcr.io/iamabdoulatif/mikhmon-v7:ui-2",
    "root-dir": "/usb1/mikhmon-app", interface: "MIKHMON", "download/extract failed": "true",
  };

  it("isBrokenMikhmonContainer reconnaît « download/extract failed »", () => {
    assert.equal(isBrokenMikhmonContainer(failedRow, "/usb1/mikhmon-layers"), true);
  });

  it("pullTmpDir : téléchargement sur la clé, /tmp sinon", () => {
    assert.equal(pullTmpDir("usb1/mikhmon-app"), "usb1/mikhmon-pull");
    assert.equal(pullTmpDir("/usb1-part1/mikhmon-app"), "usb1-part1/mikhmon-pull");
    assert.equal(pullTmpDir("flash/mikhmon-app"), "tmp/pull");
    assert.equal(pullTmpDir("mikhmon-app"), "tmp/pull");
  });

  it("répare un échec ghcr.io en recréant depuis Docker Hub, couches et pull sur la clé", async () => {
    const calls: string[][] = [];
    let current: Record<string, string> | null = { ...failedRow };
    const client = {
      async talk(words: string[]) {
        calls.push(words);
        if (words[0] === "/container/print") return current ? [current] : [];
        if (words[0] === "/container/config/print") return [{ "layer-dir": "/usb1/mikhmon-layers" }];
        if (words[0] === "/container/remove") current = null;
        if (words[0] === "/container/add") {
          const img = words.find((w) => w.startsWith("=remote-image="))!.slice(14);
          current = { ".id": "*4", name: "x", "root-dir": "/usb1/mikhmon-app", "remote-image": img, status: "running" };
        }
        return [] as Record<string, string>[];
      },
    };
    const res = await repairBrokenMikhmonContainer(client as never);
    assert.equal(res.repaired, true);
    assert.equal(current?.["remote-image"], MIKHMON_DOCKERHUB_IMAGE);
    const cfg = calls.find((w) => w[0] === "/container/config/set")!;
    assert.ok(cfg.includes("=tmpdir=usb1/mikhmon-pull"), cfg.join(" "));
  });
});
