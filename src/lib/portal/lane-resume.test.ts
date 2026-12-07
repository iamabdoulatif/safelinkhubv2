import assert from "node:assert/strict";
import { test } from "node:test";
import { LANE_NOTE_TTL_MS, laneNotes, latestPerPhone, maskPhone, noteLane, tunnelIpParam } from "./lane-resume";

test("tunnelIpParam : seulement les IP tunnel 10.66/10.67", () => {
  assert.equal(tunnelIpParam("10.66.0.37"), "10.66.0.37");
  assert.equal(tunnelIpParam("10.67.0.4"), "10.67.0.4");
  assert.equal(tunnelIpParam("192.168.1.1"), null);
  assert.equal(tunnelIpParam(undefined), null);
});

test("latestPerPhone : une commande par client, la plus récente", () => {
  const rows = [{ id: "c", phone: "1" }, { id: "b", phone: "2" }, { id: "a", phone: "1" }];
  assert.deepEqual(latestPerPhone(rows).map((r) => r.id), ["c", "b"]);
});

test("maskPhone : deux derniers chiffres", () => {
  assert.equal(maskPhone("0709100552"), "•••• 52");
});

test("laneNotes : une voie par client, la plus récente d'abord, expire avec la voie", () => {
  noteLane("r1", { mac: "A", phone: "1", link: "https://qr.pay.wave.com/a1" }, 1000);
  noteLane("r1", { mac: "B", phone: "2", link: "https://qr.pay.wave.com/b" }, 2000);
  noteLane("r1", { mac: "C", phone: "1", link: "https://qr.pay.wave.com/a2" }, 3000); // même client, autre MAC
  assert.deepEqual(laneNotes("r1", 3000).map((n) => n.link), ["https://qr.pay.wave.com/a2", "https://qr.pay.wave.com/b"]);
  assert.deepEqual(laneNotes("r1", 2000 + LANE_NOTE_TTL_MS + 1).map((n) => n.mac), ["C"]);
  assert.deepEqual(laneNotes("autre", 3000), []);
});
