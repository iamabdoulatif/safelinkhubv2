import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

// Vidéo du 07/12/2026 : dans la fenêtre Wi-Fi Android, le lien Wave finissait sur
// « Continuer quand même dans le navigateur » → navigateur par défaut (VidMate).
// En captif Android, les liens d'app sont interceptés et remplacés par le guide
// Chrome (+ lien par SMS pour Wave).
test("fenêtre Wi-Fi Android : liens d'app interceptés vers le guide Chrome", async () => {
  const src = await readFile(new URL("../src/app/portal/pay/PayMethods.tsx", import.meta.url), "utf8");
  assert.match(src, /setAndroidCaptive\(inCaptive && \/Android\/i\.test\(ua\)\)/);
  assert.equal((src.match(/e\.preventDefault\(\);\s*setHandoff\(/g) ?? []).length, 2);
  assert.match(src, /Recevoir le lien Wave par SMS/);
});
