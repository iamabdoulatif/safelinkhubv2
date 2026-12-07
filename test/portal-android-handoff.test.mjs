import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

// Vidéo du 07/12/2026 : dans la fenêtre Wi-Fi Android, le lien Wave finissait sur
// « Continuer quand même dans le navigateur » → navigateur par défaut (VidMate).
// En captif Android, les liens d'app sont interceptés et remplacés par le guide
// Chrome (+ lien par SMS pour Wave).
test("fenêtre Wi-Fi Android : app Wave forcée, guide Chrome en repli", async () => {
  const src = await readFile(new URL("../src/app/portal/pay/PayMethods.tsx", import.meta.url), "utf8");
  assert.match(src, /setAndroidCaptive\(inCaptive && \/Android\/i\.test\(ua\)\)/);
  // L'app Wave est FORCÉE (intent:// package com.wave.personal) ; le guide reste en repli.
  assert.match(src, /androidCaptive \? \(waveIntentHref\(/);
  assert.doesNotMatch(src, /e\.preventDefault\(\);\s*setHandoff\(/);
  assert.match(src, /Recevoir le lien Wave par SMS/);
});
