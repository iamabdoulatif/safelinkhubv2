import test from "node:test";
import assert from "node:assert/strict";
import { batchComment, isBatchComment, ticketPrefix } from "./batch";

test("préfixe selon la durée du forfait : 1j, 3j, 1s, 1m, 12h", () => {
  assert.equal(ticketPrefix({ durationValue: 1, durationUnit: "Days" }), "1j");
  assert.equal(ticketPrefix({ durationValue: 3, durationUnit: "Days" }), "3j");
  assert.equal(ticketPrefix({ durationValue: 1, durationUnit: "Weeks" }), "1s");
  assert.equal(ticketPrefix({ durationValue: 1, durationUnit: "Months" }), "1m");
  assert.equal(ticketPrefix({ durationValue: 12, durationUnit: "Hours" }), "12h");
  assert.equal(ticketPrefix({ durationValue: 5, durationUnit: "Minutes" }), "5mn");
  assert.equal(ticketPrefix({ durationValue: 0, durationUnit: "Unlimited" }), "");
});

test("code de lot au format MikHmon, reconnu par le on-login (préfixe vc)", () => {
  const c = batchComment("lot marché \"samedi\"", new Date(Date.UTC(2026, 11, 9)));
  assert.match(c, /^vc-\d{3}-12\.09\.26-lot marche samedi$/);
  assert.equal(c.slice(0, 2), "vc");
  assert.ok(isBatchComment(c));
  assert.match(batchComment(null, new Date(Date.UTC(2026, 0, 5))), /^vc-\d{3}-01\.05\.26$/);
  assert.equal(isBatchComment("dec/16/2026 08:00:00"), false);
});
