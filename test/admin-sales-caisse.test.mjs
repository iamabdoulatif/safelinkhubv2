import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");

// Page Ventes « la grille » (11/12/2026) : filtre par passerelle, grille puis
// ventes, net et prix moyen ; taux par NUMÉRO distinct (les copies de commande
// préparées d'avance ne gonflent pas le dénominateur).
test("ventes : filtre passerelle, net, prix moyen, export, taux par numéro", async () => {
  const view = await read("src/app/admin/sales/SalesView.tsx");
  assert.match(view, /aria-label=\{t\.gatewayFilter\}/);
  assert.match(view, /\[t\.net, argent\(net\)\]/);
  assert.match(view, /\[t\.average, /);
  assert.match(view, /salesCsv\(visibles\)/);
  // Une date mise en forme dans le navigateur changerait de jour selon le fuseau.
  assert.doesNotMatch(view, /DateTimeFormat|toLocaleDateString|toLocaleString\(/);
  const page = await read("src/app/admin/sales/page.tsx");
  assert.match(page, /s\.gateway === gateway\.label/);
  const data = await read("src/lib/sales/paid-orders.ts");
  assert.match(data, /count\(distinct \$\{portalOrders\.phone\}\)/);
});
