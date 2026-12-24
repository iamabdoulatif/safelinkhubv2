import assert from "node:assert/strict";
import { test } from "node:test";
import { autreCote, borner, tirer } from "./deplacer";

test("tirer la tête déplace la fenêtre ; un simple toucher de la poignée la change de côté", async () => {
  const page = Object.assign(new EventTarget(), { innerWidth: 1440, innerHeight: 900 });
  Object.assign(globalThis, { window: page });
  const pose: Record<string, string> = {};
  const fenetre = {
    dataset: {} as Record<string, string>,
    style: { setProperty: (nom: string, valeur: string) => void (pose[nom] = valeur) },
    getBoundingClientRect: () => ({ left: 1000, top: 200, width: 416, height: 672 }),
  };
  const tete = { closest: () => fenetre, setPointerCapture() {} };
  const geste = (type: string, x: number, y: number) =>
    page.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, clientX: x, clientY: y }));
  const poser = (sur: unknown = null) =>
    tirer({ currentTarget: tete, target: { closest: () => sur }, button: 0, pointerId: 1, clientX: 1100, clientY: 220 } as never);

  poser();
  geste("pointermove", 1102, 221); // le doigt tremble
  assert.deepEqual(pose, {});
  geste("pointermove", 800, 320);
  assert.deepEqual(pose, { "--chat-x": "700px", "--chat-y": "300px" });
  assert.ok("deplace" in fenetre.dataset);
  geste("pointerup", 800, 320);
  autreCote({ currentTarget: tete } as never); // le « click » du même geste
  geste("pointermove", 100, 100); // relâchée, elle ne suit plus
  assert.equal(pose["--chat-x"], "700px");

  await new Promise((r) => setTimeout(r, 5));
  autreCote({ currentTarget: tete } as never);
  assert.equal(pose["--chat-x"], "0px");

  poser({}); // la croix et les autres boutons ne tirent rien
  geste("pointermove", 800, 320);
  assert.equal(pose["--chat-x"], "0px");
});

test("taille : jamais trop petite pour ses boutons, ni assez grande pour cacher la page", () => {
  assert.deepEqual(borner(10, 10), [288, 288]);
  assert.deepEqual(borner(400.4, 500), [400, 500]);
  assert.deepEqual(borner(5000, 5000), [640, 900]);
});
