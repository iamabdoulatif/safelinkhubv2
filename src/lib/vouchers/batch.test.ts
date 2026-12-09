import test from "node:test";
import assert from "node:assert/strict";
import { batchComment, isBatchComment } from "./batch";

test("code de lot au format MikHmon, reconnu par le on-login (préfixe vc)", () => {
  const c = batchComment("lot marché \"samedi\"", new Date(Date.UTC(2026, 11, 9)));
  assert.match(c, /^vc-\d{3}-12\.09\.26-lot marche samedi$/);
  assert.equal(c.slice(0, 2), "vc");
  assert.ok(isBatchComment(c));
  assert.match(batchComment(null, new Date(Date.UTC(2026, 0, 5))), /^vc-\d{3}-01\.05\.26$/);
  assert.equal(isBatchComment("dec/16/2026 08:00:00"), false);
});
