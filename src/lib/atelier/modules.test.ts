import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { matches, MODULES, moduleState } from "./modules.ts";

const get = (key: string) => MODULES.find((m) => m.key === key)!;

test("un outil sans serveur derrière lui reste « à intégrer », même pour un admin", () => {
  assert.equal(moduleState(get("vlan"), "admin", 12), "planned");
  assert.equal(moduleState(get("telegram"), "superadmin", 12), "planned");
});

test("le rôle passe avant l'absence de routeur", () => {
  assert.equal(moduleState(get("backups"), "viewer", 0), "role");
  assert.equal(moduleState(get("backups"), "admin", 0), "router");
  assert.equal(moduleState(get("backups"), "admin", 1), "ready");
});

test("chaque outil disponible mène à une page qui existe", () => {
  for (const { href } of MODULES) {
    if (!href?.startsWith("/")) continue;
    const page = new URL(`../../app${href.split("?")[0]}/page.tsx`, import.meta.url);
    assert.ok(existsSync(page), href);
  }
});

test("la recherche ignore accents et casse", () => {
  assert.ok(matches("DEPANNER reseau", "Dépanner", "le réseau"));
  assert.ok(!matches("vlan", "Sauvegardes"));
});
