import assert from "node:assert/strict";
import { test } from "node:test";
import { sweepFactoryFirewall, sweepFactoryNetwork } from "./factory-defaults";

/** Routeur factice : chaque menu est une liste de lignes ; print / remove / set / add. */
function fakeRouter(menus: Record<string, Record<string, string>[]>) {
  const calls: string[] = [];
  const client = {
    async talk(words: string[]) {
      calls.push(words.join(" "));
      const [cmd, ...args] = words;
      const menu = cmd.slice(0, cmd.lastIndexOf("/"));
      const verb = cmd.slice(cmd.lastIndexOf("/") + 1);
      if (!(menu in menus)) throw new Error("no such command");
      const rows = menus[menu];
      if (verb === "print") {
        const q = args.find((a) => a.startsWith("?"));
        if (!q) return rows;
        const [k, v] = q.slice(1).split("=");
        return rows.filter((r) => r[k] === v);
      }
      const arg = (k: string) => args.find((a) => a.startsWith(`=${k}=`))?.slice(k.length + 2);
      if (verb === "remove") {
        const ids = arg("numbers")!.split(",");
        menus[menu] = rows.filter((r) => !ids.includes(r[".id"]));
      }
      if (verb === "set") {
        const row = rows.find((r) => r[".id"] === arg("numbers"))!;
        row.comment = arg("comment")!;
      }
      if (verb === "add") rows.push({ ".id": `*${rows.length + 100}`, comment: arg("comment") ?? "" });
      return [];
    },
  };
  return { client, menus, calls };
}

test("réseau : l'usine disparaît, le WAN et les listes restent", async () => {
  const r = fakeRouter({
    "/ip/dhcp-server": [
      { ".id": "*1", name: "defconf", interface: "bridge", "address-pool": "default-dhcp" },
      { ".id": "*2", name: "dhcp1", interface: "SAFELINKHUB-BRIDGE", "address-pool": "POOL-HOTSPOT" },
    ],
    "/ip/dhcp-server/network": [{ ".id": "*1", address: "192.168.88.0/24", comment: "defconf" }],
    "/ip/pool": [{ ".id": "*1", name: "default-dhcp" }, { ".id": "*2", name: "POOL-HOTSPOT" }],
    "/ip/dns/static": [{ ".id": "*1", name: "router.lan", comment: "defconf" }],
    "/ip/address": [
      { ".id": "*1", address: "192.168.88.1/24", interface: "bridge", comment: "defconf" },
      { ".id": "*2", address: "10.66.0.100/32", interface: "safelinkhub-wg0" },
    ],
    "/interface/list/member": [
      { ".id": "*1", list: "WAN", interface: "E1-WAN-FAI", comment: "defconf" },
      { ".id": "*2", list: "LAN", interface: "safelinkhub-wg0", comment: "SafeLinkHub" },
    ],
    "/interface/bridge/port": [{ ".id": "*1", bridge: "bridge", interface: "ether5", comment: "defconf" }],
    "/interface/bridge": [
      { ".id": "*1", name: "bridge", comment: "defconf" },
      { ".id": "*2", name: "SAFELINKHUB-BRIDGE" },
    ],
    "/interface/list": [{ ".id": "*1", name: "WAN", comment: "defconf" }],
    "/ip/dhcp-client": [{ ".id": "*1", interface: "E1-WAN-FAI", comment: "defconf" }],
  });
  const log: string[] = [];
  await sweepFactoryNetwork(r.client, "SAFELINKHUB-BRIDGE", log);

  assert.deepEqual(r.menus["/ip/dhcp-server"].map((x) => x.name), ["dhcp1"]);
  assert.deepEqual(r.menus["/ip/pool"].map((x) => x.name), ["POOL-HOTSPOT"]);
  assert.equal(r.menus["/ip/dns/static"].length, 0);
  assert.deepEqual(r.menus["/ip/address"].map((x) => x.address), ["10.66.0.100/32"]);
  assert.deepEqual(r.menus["/interface/list/member"].map((x) => x.interface), ["safelinkhub-wg0"]);
  assert.deepEqual(r.menus["/interface/bridge"].map((x) => x.name), ["SAFELINKHUB-BRIDGE"]);
  assert.equal(r.menus["/interface/bridge/port"].length, 0);
  // Le client DHCP du WAN reste (le tunnel en dépend), sans l'étiquette d'usine.
  assert.equal(r.menus["/ip/dhcp-client"][0].comment, "SafeLinkHub WAN");
  assert.equal(r.menus["/interface/list"][0].comment, "SafeLinkHub");
  assert.ok(!log.some((l) => l.startsWith("FAIL")), log.join("\n"));

  // Second passage : plus rien à faire.
  const before = r.calls.length;
  await sweepFactoryNetwork(r.client, "SAFELINKHUB-BRIDGE", log);
  assert.ok(!r.calls.slice(before).some((c) => c.includes("/remove")));
});

test("réseau : le bridge gardé n'est jamais supprimé, même étiqueté defconf", async () => {
  const r = fakeRouter({
    "/interface/bridge": [{ ".id": "*1", name: "SAFELINKHUB-BRIDGE", comment: "defconf" }],
    "/interface/bridge/port": [{ ".id": "*1", bridge: "SAFELINKHUB-BRIDGE", interface: "ether2", comment: "defconf" }],
  });
  await sweepFactoryNetwork(r.client, "SAFELINKHUB-BRIDGE", []);
  assert.equal(r.menus["/interface/bridge"].length, 1);
  assert.equal(r.menus["/interface/bridge/port"].length, 1);
});

test("pare-feu : règles d'usine supprimées, règles dynamiques et SaaS gardées, second passage sans effet", async () => {
  const r = fakeRouter({
    "/ip/firewall/filter": [
      { ".id": "*1", comment: "defconf: drop all not coming from LAN" },
      { ".id": "*2", comment: "defconf: fasttrack" },
      { ".id": "*3", comment: "special dummy rule to show fasttrack counters", dynamic: "true" },
      { ".id": "*4", comment: "safelinkhub-securite" },
    ],
    "/ip/firewall/nat": [{ ".id": "*1", comment: "defconf: masquerade" }, { ".id": "*2", comment: "Docker NAT" }],
  });
  const log: string[] = [];
  await sweepFactoryFirewall(r.client, log);
  assert.deepEqual(r.menus["/ip/firewall/filter"].map((x) => x[".id"]), ["*3", "*4"]);
  assert.deepEqual(r.menus["/ip/firewall/nat"].map((x) => x.comment), ["Docker NAT"]);

  const before = log.length;
  await sweepFactoryFirewall(r.client, log);
  assert.equal(log.length, before);
});
