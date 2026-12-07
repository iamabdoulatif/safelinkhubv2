import assert from "node:assert/strict";
import { test } from "node:test";
import { latestPerMac, maskPhone, tunnelIpParam } from "./lane-resume";

test("tunnelIpParam : seulement les IP tunnel 10.66/10.67", () => {
  assert.equal(tunnelIpParam("10.66.0.37"), "10.66.0.37");
  assert.equal(tunnelIpParam("10.67.0.4"), "10.67.0.4");
  assert.equal(tunnelIpParam("192.168.1.1"), null);
  assert.equal(tunnelIpParam(undefined), null);
});

test("latestPerMac : une commande par appareil, la plus récente", () => {
  const rows = [{ id: "c", mac: "A" }, { id: "b", mac: "B" }, { id: "a", mac: "A" }];
  assert.deepEqual(latestPerMac(rows).map((r) => r.id), ["c", "b"]);
});

test("maskPhone : deux derniers chiffres", () => {
  assert.equal(maskPhone("0709100552"), "•••• 52");
});
