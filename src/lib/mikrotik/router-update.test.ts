import { test } from "node:test";
import assert from "node:assert/strict";
import { readUpdateState, runRouterUpdate, type Transport } from "./router-update";

function fixture(o: { confirm?: boolean; changeIdentity?: boolean; reject?: boolean; searchFails?: boolean; installed?: string; autoUpgrade?: string; firmware?: string; statuses?: string[] } = {}) {
  let now = 0;
  let version = o.installed ?? "7.19";
  let firmware = o.firmware ?? version;
  let flashed = false;
  const pkgs: Record<string, string>[] = [
    { ".id": "*0", name: "routeros" },
    { ".id": "*1", name: "wifi-qcom" },
    { ".id": "*2", name: "container", available: "true", disabled: "true" },
  ];
  const commands: string[][] = [];
  const statuses = [...(o.statuses ?? [])];
  let pending: string[] | undefined;
  const t: Transport = {
    async read(path) {
      if (path === "/system/routerboard/print") return [{ "serial-number": o.changeIdentity && commands.length ? "OTHER" : "SERIAL", "current-firmware": firmware, "upgrade-firmware": version }];
      if (path === "/system/resource/print") return [{ version }];
      if (path === "/system/package/update/print") return [{ "latest-version": "7.20", status: o.searchFails ? "ERROR: connection failed" : (statuses.length > 1 ? statuses.shift() : statuses[0]) ?? "New version is available" }];
      if (path === "/system/package/print") return pkgs;
      if (path === "/system/routerboard/settings/print" && o.autoUpgrade) return [{ "auto-upgrade": o.autoUpgrade }];
      return [];
    },
    async command(words) {
      commands.push(words);
      if (words[0] === "/system/routerboard/upgrade") flashed = true;
    },
    async begin(words) {
      commands.push(words);
      pending = words;
      return { error: () => (o.reject ? new Error("not enough permissions") : undefined), close() {} };
    },
  };
  const ids = (cmd: string) => commands.find((c) => c[0] === cmd)?.[1].split("=")[2].split(",") ?? [];
  const clock = {
    now: () => now,
    async sleep(ms: number) {
      now += ms;
      if (!pending || o.confirm === false) return;
      if (pending[0].endsWith("/install")) version = "7.20";
      else {
        if (flashed) firmware = version;
        for (const p of pkgs) if (ids("/system/package/enable").includes(p[".id"])) { delete p.available; delete p.disabled; }
        for (const p of pkgs) if (ids("/system/package/uninstall").includes(p[".id"])) { p.available = "true"; p.disabled = "true"; }
      }
      pending = undefined;
    },
  };
  return { t, commands, clock, at: (cmd: string) => commands.findIndex((c) => c[0] === cmd) };
}

test("RouterOS puis firmware : chaque redémarrage vérifié, dans l'ordre", async () => {
  const f = fixture();
  const res = await runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock);
  assert.equal(res.version, "7.20");
  assert.ok(f.at("/system/package/update/install") < f.at("/system/routerboard/upgrade"));
  assert.ok(f.at("/system/routerboard/upgrade") < f.at("/system/reboot"));
  assert.deepEqual(res.changes, ["RouterOS 7.19 → 7.20", "firmware 7.19 → 7.20"]);
});

test("sans redémarrage confirmé : délai dépassé, rien n'est renvoyé", async () => {
  const f = fixture({ confirm: false });
  await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock), /délai/i);
  assert.equal(f.commands.filter((c) => c[0].endsWith("/install")).length, 1);
  assert.equal(f.at("/system/routerboard/upgrade"), -1);
});

test("refus API explicite : arrêt immédiat", async () => {
  const f = fixture({ reject: true });
  await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock), /permissions/);
});

test("ne reprend jamais sur un routeur différent", async () => {
  const f = fixture({ changeIdentity: true });
  await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock), /Identité/);
});

test("recherche de mise à jour en échec : aucune installation", async () => {
  const f = fixture({ searchFails: true });
  await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock), /ERROR/);
  assert.equal(f.at("/system/package/update/install"), -1);
});

test("version installée plus récente que le canal : pas de rétrogradation", async () => {
  const f = fixture({ installed: "7.21" });
  await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock), /plus ancienne/);
});

test("paquets : activés puis UN seul apply-changes qui applique aussi le firmware", async () => {
  const f = fixture({ installed: "7.20" });
  const res = await runRouterUpdate(f.t, () => {}, { routeros: false, packages: ["routeros", "wifi-qcom", "container"] }, f.clock);
  assert.deepEqual(f.commands.find((c) => c[0] === "/system/package/enable"), ["/system/package/enable", "=numbers=*2"]);
  assert.equal(f.commands.filter((c) => c[0] === "/system/package/apply-changes").length, 1);
  assert.equal(f.at("/system/reboot"), -1);
  assert.equal(f.at("/system/package/update/install"), -1);
  assert.ok(res.changes.some((c) => c.includes("container")));
});

test("décoché = désinstallé, routeros jamais retiré", async () => {
  const f = fixture({ installed: "7.20" });
  await runRouterUpdate(f.t, () => {}, { routeros: false, packages: [] }, f.clock);
  assert.deepEqual(f.commands.find((c) => c[0] === "/system/package/uninstall"), ["/system/package/uninstall", "=numbers=*1"]);
});

test("nom de paquet invalide ou inconnu : refus avant toute écriture", async () => {
  for (const bad of ["x;/system/reset", "zerotier"]) {
    const f = fixture({ installed: "7.20" });
    await assert.rejects(runRouterUpdate(f.t, () => {}, { routeros: false, packages: [bad] }, f.clock), /Paquet introuvable|invalide/);
    assert.equal(f.commands.length, 0);
  }
});

test("liste absente : aucun paquet touché, déjà à jour", async () => {
  const f = fixture({ installed: "7.20" });
  const res = await runRouterUpdate(f.t, () => {}, { routeros: false }, f.clock);
  assert.equal(f.commands.length, 0);
  assert.deepEqual(res.changes, []);
});

test("firmware forcé : auto-upgrade=yes posé une fois, avant le redémarrage RouterOS", async () => {
  const f = fixture({ autoUpgrade: "false" });
  await runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock);
  const sets = f.commands.filter((c) => c[0] === "/system/routerboard/settings/set");
  assert.deepEqual(sets, [["/system/routerboard/settings/set", "=auto-upgrade=yes"]]);
  assert.ok(f.at("/system/routerboard/settings/set") < f.at("/system/package/update/install"));

  const already = fixture({ autoUpgrade: "true" });
  await runRouterUpdate(already.t, () => {}, { routeros: true }, already.clock);
  assert.equal(already.at("/system/routerboard/settings/set"), -1);
});

test("recherche refusée faute de droits : la lecture demande le compte admin", async () => {
  const f = fixture();
  const refuse = (message: string): Transport => ({ ...f.t, command: async () => { throw new Error(message); } });
  assert.equal((await readUpdateState(refuse("not enough permissions (9)"), f.clock)).needsAdmin, true);
  assert.equal((await readUpdateState(refuse("Read timed out"), f.clock)).needsAdmin, false);
  assert.equal((await readUpdateState(f.t, f.clock)).needsAdmin, false);
});

test("CHR/x86 : sans menu RouterBOARD, la mise à jour lit et s'applique quand même", async () => {
  const f = fixture();
  const chr: Transport = {
    ...f.t,
    read: async (path) => {
      if (path === "/system/routerboard/print") throw new Error("no such command prefix");
      return f.t.read(path);
    },
  };
  assert.equal((await readUpdateState(chr, f.clock)).firmware, undefined);
  const res = await runRouterUpdate(chr, () => {}, { routeros: true, packages: ["wifi-qcom", "container"] }, f.clock);
  assert.deepEqual(res.changes, ["RouterOS 7.19 → 7.20", "installation de container"]);
});

test("firmware seul (bouton « Redémarrer maintenant ») : posé, redémarré, vérifié ; RouterOS 6 compris", async () => {
  for (const [installed, firmware] of [["7.20", "7.19"], ["6.49.19 (long-term)", "6.48.6"]]) {
    const f = fixture({ installed, firmware });
    const res = await runRouterUpdate(f.t, () => {}, { routeros: false }, f.clock);
    assert.ok(f.at("/system/routerboard/upgrade") >= 0 && f.at("/system/routerboard/upgrade") < f.at("/system/reboot"));
    assert.equal(f.at("/system/package/update/install"), -1);
    assert.deepEqual(res.changes, [`firmware ${firmware} → ${installed}`]);
  }
  const v6 = fixture({ installed: "6.49.19" });
  await assert.rejects(runRouterUpdate(v6.t, () => {}, { routeros: true }, v6.clock), /exige RouterOS 7/);
});

test("« getting changelog... » est une étape de la recherche, pas une panne", async () => {
  const suite = ["finding out latest version...", "getting changelog...", "New version is available"];
  const f = fixture({ statuses: suite });
  assert.deepEqual((await runRouterUpdate(f.t, () => {}, { routeros: true }, f.clock)).changes[0], "RouterOS 7.19 → 7.20");

  // Changelog qui n'arrive jamais : la version cible est connue, on continue.
  const bloque = fixture({ statuses: ["getting changelog..."] });
  assert.equal((await runRouterUpdate(bloque.t, () => {}, { routeros: true }, bloque.clock)).changes[0], "RouterOS 7.19 → 7.20");

  // Version cible jamais trouvée : on s'arrête sans rien installer.
  const perdu = fixture({ statuses: ["finding out latest version..."] });
  await assert.rejects(runRouterUpdate(perdu.t, () => {}, { routeros: true }, perdu.clock), /non terminée/);
  assert.equal(perdu.at("/system/package/update/install"), -1);
});
