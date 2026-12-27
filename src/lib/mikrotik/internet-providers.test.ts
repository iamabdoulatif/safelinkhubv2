import assert from "node:assert/strict";
import { test } from "node:test";
import { INTERNET_PROVIDERS, internetProvider } from "./internet-providers";
import { LINK_TYPES } from "./link-usage";

test("chaque fournisseur a un identifiant unique et un type de lien connu", () => {
  assert.equal(new Set(INTERNET_PROVIDERS.map((p) => p.id)).size, INTERNET_PROVIDERS.length);
  for (const p of INTERNET_PROVIDERS) assert.ok(LINK_TYPES.some((t) => t.value === p.linkType), p.id);
});

test("seul Starlink déclenche le suivi Starlink", () => {
  assert.deepEqual(INTERNET_PROVIDERS.filter((p) => p.linkType === "starlink").map((p) => p.id), ["starlink"]);
});

test("une valeur inconnue n'est jamais acceptée", () => {
  for (const v of [undefined, null, "", "toString", "Canalbox", 3]) assert.equal(internetProvider(v), undefined);
  assert.equal(internetProvider("moov")?.name, "Moov Africa Fibre");
});
