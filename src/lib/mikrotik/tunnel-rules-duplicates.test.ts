import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ensureMikhmonTunnelAccess } from "./mikhmon-tunnel-access";
import { ensureSshTunnelAccess } from "./ssh-tunnel-access";

type Row = Record<string, string>;

/** Routeur simulé : ses tables filter/nat vivent, `refuse` fait échouer une lecture par commentaire. */
function fakeRouter(tables: { filter?: Row[]; nat?: Row[] } = {}, refuse = false) {
  const store: Record<string, Row[]> = {
    "/ip/firewall/filter": tables.filter ?? [],
    "/ip/firewall/nat": tables.nat ?? [],
  };
  let next = 1000;
  const client = {
    async talk(words: string[]): Promise<Row[]> {
      const [, path, verb] = words[0].match(/^(.*)\/([^/]+)$/) ?? [];
      const attrs = Object.fromEntries(
        words.slice(1).map((w) => [w.slice(1, w.indexOf("=", 1)), w.slice(w.indexOf("=", 1) + 1)]),
      );
      if (words[0] === "/interface/print") return attrs.name === "safelinkhub-wg0" ? [{ ".id": "*wg" }] : [];
      const rows = store[path];
      if (!rows) return [];
      if (verb === "print") {
        if (refuse && "comment" in attrs) throw new Error("interrupted");
        return rows.filter((r) => Object.entries(attrs).every(([k, v]) => r[k] === v));
      }
      if (verb === "add" && attrs["place-before"] && !rows.some((r) => r[".id"] === attrs["place-before"])) {
        throw new Error("no such item");
      }
      if (verb === "add") rows.push({ ...attrs, ".id": `*${next++}` });
      if (verb === "remove") {
        const ids = attrs.numbers.split(",");
        store[path] = rows.filter((r) => !ids.includes(r[".id"]));
      }
      if (verb === "set") Object.assign(rows.find((r) => r[".id"] === attrs.numbers) ?? {}, attrs);
      return [];
    },
  };
  return { client: client as never, filter: () => store["/ip/firewall/filter"], nat: () => store["/ip/firewall/nat"] };
}

const sshRule = (id: string, extra: Row = {}): Row => ({
  ".id": id, chain: "input", action: "accept", protocol: "tcp", "dst-port": "22",
  "in-interface": "safelinkhub-wg0", comment: "Allow SSH/SFTP via SafeLinkHub tunnel (safelinkhub-wg0)", ...extra,
});
const mikhmonRule = (id: string, extra: Row = {}): Row => ({
  ".id": id, chain: "forward", action: "accept", protocol: "tcp", "dst-port": "80", "dst-address": "11.11.11.11",
  "in-interface": "safelinkhub-wg0", comment: "Allow MikHmon via SafeLinkHub tunnel (safelinkhub-wg0)", ...extra,
});
const natRule = (id: string, extra: Row = {}): Row => ({
  ".id": id, chain: "dstnat", action: "dst-nat", protocol: "tcp", "dst-port": "8089",
  "to-addresses": "11.11.11.11", comment: "MikHmon via tunnel", ...extra,
});
const ids = (rows: Row[]) => rows.map((r) => r[".id"]);

describe("règles de tunnel : une seule de chaque", () => {
  it("n'ajoute rien quand le routeur refuse la lecture", async () => {
    const r = fakeRouter({ filter: [sshRule("*1"), mikhmonRule("*2")], nat: [natRule("*3")] }, true);
    await ensureSshTunnelAccess(r.client);
    await ensureMikhmonTunnelAccess(r.client);
    assert.deepEqual(ids(r.filter()), ["*1", "*2"]);
    assert.deepEqual(ids(r.nat()), ["*3"]);
  });

  it("retire les copies et garde la première", async () => {
    const r = fakeRouter({
      filter: [sshRule("*1"), sshRule("*2"), sshRule("*3"), mikhmonRule("*4"), mikhmonRule("*5")],
      nat: [natRule("*6"), natRule("*7")],
    });
    await ensureSshTunnelAccess(r.client);
    await ensureMikhmonTunnelAccess(r.client);
    assert.deepEqual(ids(r.filter()), ["*1", "*4"]);
    assert.deepEqual(ids(r.nat()), ["*6"]);
  });

  it("garde une règle active, jamais seulement une règle désactivée", async () => {
    const r = fakeRouter({ filter: [sshRule("*1", { disabled: "true" }), sshRule("*2", { disabled: "false" })] });
    await ensureSshTunnelAccess(r.client);
    assert.deepEqual(ids(r.filter()), ["*2"]);
  });

  it("remplace une règle restée sur une interface supprimée (« *C »)", async () => {
    const r = fakeRouter({ filter: [sshRule("*1", { "in-interface": "*C" })] });
    await ensureSshTunnelAccess(r.client);
    assert.deepEqual(r.filter().map((x) => x["in-interface"]), ["safelinkhub-wg0"]);

    const mixte = fakeRouter({ filter: [sshRule("*1", { "in-interface": "*C" }), sshRule("*2"), sshRule("*3")] });
    await ensureSshTunnelAccess(mixte.client);
    assert.deepEqual(ids(mixte.filter()), ["*2"]);
  });

  it("laisse une règle au même commentaire mais réglée autrement", async () => {
    const r = fakeRouter({ nat: [natRule("*1"), natRule("*2", { "dst-port": "9000" })] });
    await ensureMikhmonTunnelAccess(r.client);
    assert.deepEqual(ids(r.nat()), ["*1", "*2"]);
  });

  it("pose la règle quand elle manque vraiment, une seule fois", async () => {
    const r = fakeRouter();
    for (let i = 0; i < 2; i++) {
      await ensureSshTunnelAccess(r.client);
      await ensureMikhmonTunnelAccess(r.client);
    }
    assert.equal(r.filter().length, 2);
    assert.equal(r.nat().length, 1);
  });
});
