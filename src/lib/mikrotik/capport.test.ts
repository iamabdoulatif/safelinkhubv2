import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCapportDisablePlan,
  buildCapportEnablePlan,
  capportActive,
  capportHub,
  cidrContains,
  networkOf,
  type CapportState,
} from "./capport";

const base: CapportState = {
  hub: "10.66.0.1",
  optionId: null,
  networks: [{ id: "*1", address: "10.0.0.0/19", dhcpOption: "" }],
  tagged: [],
};

test("capportHub : hub du tunnel 10.66 / 10.67, rien d'autre", () => {
  assert.equal(capportHub("10.66.0.73"), "10.66.0.1");
  assert.equal(capportHub("10.67.0.5"), "10.67.0.1");
  assert.equal(capportHub("192.168.1.2"), null);
  assert.equal(capportHub(null), null);
});

test("networkOf : adresse d'interface → réseau DHCP", () => {
  assert.equal(networkOf("10.0.0.1/19"), "10.0.0.0/19");
  assert.equal(networkOf("192.168.88.1/24"), "192.168.88.0/24");
  assert.equal(networkOf("n'importe quoi"), null);
});

test("pose : option, réseau, DNS, 3 dst-nat DANS L'ORDRE, masquerade, walled-garden", () => {
  const steps = buildCapportEnablePlan(base);
  const w = steps.map((s) => s.words.join(" "));
  assert.match(w[0], /option\/add.*=code=114.*=value='https:\/\/capport\.safelinkhub\.io\/api'/);
  assert.match(w[1], /network\/set =\.id=\*1 =dhcp-option=slh-capport$/);
  const nat = w.filter((x) => x.includes("dst-nat"));
  assert.deepEqual(nat.map((x) => /to-ports=(\d+)/.exec(x)?.[1]), ["18445", "18443", "18444"]);
  assert.match(nat[0], /src-address-list=slh-paiement/);
  assert.match(nat[1], /hotspot=!auth/);
  assert.ok(w.some((x) => /walled-garden\/ip\/add.*dst-port=18443/.test(x)));
  // Hotspot en login HTTPS : le 443 du non-connecté doit échapper à sa redirection.
  assert.ok(w.some((x) => /walled-garden\/ip\/add =dst-address=10\.66\.0\.1 =protocol=tcp =dst-port=443 /.test(x)));
  assert.ok(steps.every((s) => !s.words.some((x) => x.includes("10.67."))));
});

test("pose : les options DHCP existantes du réseau sont conservées", () => {
  const steps = buildCapportEnablePlan({ ...base, networks: [{ id: "*2", address: "10.0.0.0/19", dhcpOption: "slh-autre" }] });
  assert.ok(steps.some((s) => s.words.includes("=dhcp-option=slh-autre,slh-capport")));
});

test("pose idempotente : réentrée → anciennes entrées retirées, option non redéclarée", () => {
  const steps = buildCapportEnablePlan({
    ...base,
    optionId: "*9",
    networks: [{ id: "*1", address: "10.0.0.0/19", dhcpOption: "slh-capport" }],
    tagged: [{ path: "/ip/firewall/nat", id: "*A" }],
  });
  assert.deepEqual(steps[0].words, ["/ip/firewall/nat/remove", "=.id=*A"]);
  assert.ok(!steps.some((s) => s.words[0] === "/ip/dhcp-server/option/add"));
  assert.ok(!steps.some((s) => s.words[0] === "/ip/dhcp-server/network/set"));
});

test("retrait : option retirée des réseaux AVANT sa suppression, rien d'autre touché", () => {
  const s: CapportState = {
    ...base,
    optionId: "*9",
    networks: [{ id: "*1", address: "10.0.0.0/19", dhcpOption: "slh-autre,slh-capport" }],
    tagged: [{ path: "/ip/dns/static", id: "*D" }],
  };
  const steps = buildCapportDisablePlan(s);
  assert.deepEqual(steps.map((x) => x.words[0]), [
    "/ip/dhcp-server/network/set",
    "/ip/dns/static/remove",
    "/ip/dhcp-server/option/remove",
  ]);
  assert.ok(steps[0].words.includes("=dhcp-option=slh-autre"));
});

test("actif seulement si tout est posé", () => {
  assert.equal(capportActive(base), false);
  const posé: CapportState = {
    ...base,
    optionId: "*9",
    networks: [{ id: "*1", address: "10.0.0.0/19", dhcpOption: "slh-capport" }],
    tagged: Array.from({ length: 6 }, (_, i) => ({ path: "/ip/firewall/nat", id: `*${i}` })),
  };
  assert.equal(capportActive(posé), true);
  assert.equal(capportActive({ ...posé, tagged: posé.tagged.slice(0, 3) }), false);
});

test("hub dans le réseau du hotspot (10.0.0.0/8) → adresse annoncée hors réseau, NAT vers le hub", () => {
  assert.equal(cidrContains("10.0.0.0/8", "10.66.0.1"), true);
  assert.equal(cidrContains("10.0.0.0/16", "10.66.0.1"), false);
  const w = buildCapportEnablePlan({ ...base, networks: [{ id: "*1", address: "10.0.0.0/8", dhcpOption: "" }] }).map((s) =>
    s.words.join(" "),
  );
  assert.ok(w.some((x) => /dns\/static\/add.*=address=172\.31\.255\.253/.test(x)));
  const nat = w.filter((x) => x.includes("dst-nat"));
  assert.ok(nat.every((x) => x.includes("=dst-address=172.31.255.253") && x.includes("=to-addresses=10.66.0.1")));
  // Réseau qui n'englobe pas le hub : comme le pilote (hub direct).
  assert.ok(buildCapportEnablePlan(base).some((s) => s.words.includes("=address=10.66.0.1")));
});
