import assert from "node:assert/strict";
import test from "node:test";
import { frameRect, keyFrames, nextFrame, stageAt, STAGE_STARTS } from "./film-timeline.ts";

test("les légendes suivent le montage, dans les deux sens", () => {
  assert.equal(stageAt(0), -1);
  assert.equal(stageAt(0.119), -1);
  assert.deepEqual(STAGE_STARTS.map((p) => stageAt(p)), [0, 1, 2, 3]);
  assert.equal(stageAt(0.439), 0);
  assert.equal(stageAt(0.679), 1);
  assert.equal(stageAt(1), 3);
});

test("on charge les voisines immédiates, les poses clés, puis le sens du mouvement", () => {
  const done = new Set<number>();
  const has = (i: number) => done.has(i);
  assert.equal(nextFrame(240, 0, 1, has), 0);
  for (let i = 0; i <= 4; i++) done.add(i);
  assert.equal(nextFrame(240, 0, 1, has), keyFrames(240)[1]);
  keyFrames(240).forEach((i) => done.add(i));
  assert.equal(nextFrame(240, 100, 1, has), 100);
  for (let i = 96; i <= 104; i++) done.add(i);
  assert.equal(nextFrame(240, 100, 1, has), 105);
  assert.equal(nextFrame(240, 100, -1, has), 95);
});

test("sans défilement, le film entier n'est pas téléchargé", () => {
  const done = new Set<number>();
  for (let i = nextFrame(240, 0, 1, (n) => done.has(n)); i !== undefined; i = nextFrame(240, 0, 1, (n) => done.has(n))) done.add(i);
  assert.ok(done.size < 70, `${done.size} images`);
});

test("rien n'est rogné en hauteur, et le sujet reste dans le cadre", () => {
  for (const [w, h] of [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [3440, 1440]]) {
    for (let p = 0; p <= 1; p += 0.05) {
      const r = frameRect(p, w, h);
      assert.ok(r.y >= -0.5 && r.height <= h + 0.5, `${w}×${h} à ${p} : hauteur rognée`);
      const subject = r.x + (r.width * 1344) / 2304;
      assert.ok(subject > w * 0.38 && subject < w * 0.8, `${w}×${h} à ${p} : sujet à ${subject / w}`);
      assert.ok(r.x + r.width >= w - 0.5, "vide à droite");
      if (p < 0.12) assert.ok(r.x + (r.width * 1900) / 2304 <= w, `${w}×${h} à ${p} : antenne droite coupée`);
      if (p > 0.95) assert.ok(r.x + (r.width * 2250) / 2304 <= w, `${w}×${h} à ${p} : troisième village coupé`);
    }
  }
});
