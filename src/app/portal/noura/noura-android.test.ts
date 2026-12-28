import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

/**
 * Le portail s'ouvre sur des Android dont le navigateur ne se met plus à jour.
 * Tailwind 4 range ses classes dans @layer, ignoré avant Chrome 99 : la page de
 * Noura s'y affichait sans aucune mise en forme (28/12/2026).
 */
const DOSSIER = "src/app/portal/noura";
const lire = (f: string) => readFile(f, "utf8");

test("la page de Noura ne dépend d'aucune classe Tailwind", async () => {
  const source = await lire(`${DOSSIER}/NouraPortail.tsx`);
  assert.deepEqual([...source.matchAll(/className="([^"]+)"/g)].map((m) => m[1]), []);
  // « theme-slate » (les couleurs) est la seule classe globale : elle est hors @layer.
  const melees = [...source.matchAll(/className=\{`([^`]*)`\}/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, "").trim());
  assert.deepEqual(melees.filter(Boolean), ["theme-slate"]);
  const css = await lire(`${DOSSIER}/noura.module.css`);
  const classes = new Set([...source.matchAll(/\bs\.([a-zA-Z]+)\b/g)].map((m) => m[1]));
  assert.ok(classes.size > 20);
  for (const c of classes) assert.match(css, new RegExp(`\\.${c}\\b`), `classe .${c} absente de la feuille`);
});

test("sa feuille de style ne contient que ce que comprend un vieux Chrome", async () => {
  const css = (await lire(`${DOSSIER}/noura.module.css`)).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /@layer|color-mix|oklch|:is\(|:where\(|:has\(|(^|[\s;{])(gap|inset|translate|aspect-ratio)\s*:|\b(min|max|clamp)\(/m);
  // dvh seulement derrière @supports, avec un repli.
  assert.equal(css.match(/100dvh/g)?.length, 3);
});

test("le code est traduit pour les anciens navigateurs, sur tout le site", async () => {
  const { browserslist } = JSON.parse(await lire("package.json")) as { browserslist: string[] };
  const chrome = browserslist.find((b) => b.startsWith("chrome")) ?? "";
  assert.ok(Number(/\d+/.exec(chrome)?.[0]) <= 80, chrome);
  assert.match(await lire("src/instrumentation-client.ts"), /"findLast"[\s\S]*"hasOwn"[\s\S]*"replaceAll"[\s\S]*"allSettled"/);
  assert.match(await lire(`${DOSSIER}/page.tsx`), /interactiveWidget: "resizes-content"/);
});
