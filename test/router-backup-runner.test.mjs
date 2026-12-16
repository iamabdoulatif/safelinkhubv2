import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../deploy/router-backup.cjs";

test("seuls les échecs sont rejoués, une fois, même après une erreur HTTP", async () => {
  const calls = [];
  const result = await run(undefined, async id => {
    calls.push(id);
    if (!id) return { captured: 1, failed: 2, results: [
      { id: "a", ok: true }, { id: "b", ok: false }, { id: "c", ok: false },
    ] };
    if (id === "b") throw new Error("HTTP 400");
    return { success: true };
  });
  assert.deepEqual(calls, [undefined, "b", "c"]);
  assert.deepEqual(result, { captured: 2, retried: 2, failed: ["b"] });
});

test("un bilan invalide ne déclenche pas une nouvelle sauvegarde globale", async () => {
  await assert.rejects(run(undefined, async () => ({ results: [{ ok: false }] })), /invalides/);
  await assert.rejects(run("a", async () => ({ success: false })), /ciblée/);
});
