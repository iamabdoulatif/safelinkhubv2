import assert from "node:assert/strict";
import test from "node:test";
import { captionAt, FRAME_COUNT, frameAt, frameRect, keyFrames, LENGTH, nextFrame, sceneAt, SCENES, sharpFrame, STOPS } from "./film-timeline.ts";

test("le film avance sans jamais reculer, et tient chaque scène à l'arrêt", () => {
  assert.equal(frameAt(0), 0);
  assert.equal(frameAt(LENGTH), FRAME_COUNT - 1);
  let before = -1;
  for (let s = 0; s <= LENGTH; s += 0.01) {
    assert.ok(frameAt(s) >= before, `recul à ${s}`);
    before = frameAt(s);
  }
  SCENES.forEach((scene, i) => {
    assert.ok(Math.abs(frameAt(STOPS[i][0]) - scene.hold[0]) < 1e-6);
    assert.ok(Math.abs(frameAt(STOPS[i][1]) - scene.hold[1]) < 1e-6);
    // Une légende désigne une pièce : l'image ne doit pas bouger dessous.
    if (scene.parts) assert.equal(scene.hold[0], scene.hold[1]);
  });
});

test("une seule phrase à la fois, entière à l'arrêt ; la dernière reste", () => {
  assert.equal(sceneAt(0), -1);
  STOPS.forEach(([from, to], i) => assert.equal(sceneAt((from + to) / 2), i));
  for (let s = 0; s <= LENGTH; s += 0.01) {
    const seen = SCENES.filter((_, i) => captionAt(i, s).inn > 0 && captionAt(i, s).out < 1);
    assert.ok(seen.length <= 1, `${seen.length} phrases à ${s}`);
  }
  assert.deepEqual(captionAt(SCENES.length - 1, LENGTH), { inn: 1, out: 0 });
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
  assert.ok(done.size < 80, `${done.size} images`);
});

test("à chaque scène, le sujet reste dans le cadre, sur ordinateur, tablette et téléphone", () => {
  for (const [w, h] of [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [3440, 1440], [820, 1180], [390, 844], [360, 640], [844, 390]]) {
    STOPS.forEach(([from, to], i) => {
      const r = frameRect((from + to) / 2, w, h);
      const at = (x: number) => (r.x + (r.width * x) / 2304) / w;
      const x = at(SCENES[i][w > h && h >= 520 ? "wide" : "tall"].sx);
      assert.ok(x > 0.2 && x < 0.8, `${w}×${h}, scène ${i} : sujet à ${x}`);
      if (w >= 1024) for (const p of SCENES[i].parts ?? []) assert.ok(at(p.word) > 0.08 && at(p.word) < 0.93, `${w}×${h}, scène ${i} : légende coupée`);
    });
  }
});

test("à l'arrêt, l'image 4K la plus proche existe toujours", () => {
  for (let i = 0; i <= 329; i += 0.3) {
    const s = sharpFrame(i, 330);
    assert.ok(s % 2 === 0 && s >= 0 && s < 330 && Math.abs(s - i) <= 1.5, `${i} → ${s}`);
  }
});
