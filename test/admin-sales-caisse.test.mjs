import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");

// Page Ventes « caisse » (proposition A, 08/12/2026) : chiffres clés, filtre
// par passerelle, tableau en premier ; taux par NUMÉRO distinct (les copies de
// commande préparées d'avance ne gonflent pas le dénominateur).
test("ventes : filtre passerelle, tableau avant les graphiques, taux par numéro", async () => {
  const view = await read("src/app/admin/sales/SalesView.tsx");
  assert.match(view, /aria-label="Passerelle"/);
  assert.match(view, /t\.buyersHint\(conversion\.paid, conversion\.attempted\)/);
  assert.ok(view.indexOf("overflow-hidden rounded-2xl border border-line bg-paper") < view.indexOf("{t.daily}"));
  const page = await read("src/app/admin/sales/page.tsx");
  assert.match(page, /gatewaySlug\(s\.gateway\) === gw/);
  const data = await read("src/lib/sales/paid-orders.ts");
  assert.match(data, /count\(distinct \$\{portalOrders\.phone\}\)/);
});
