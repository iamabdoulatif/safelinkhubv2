import assert from "node:assert/strict";
import { test } from "node:test";
import type { RouterOSClient } from "./client";
import { repairSalesDisplay } from "./router-audit-fixes";
import { ensureOwnerSweep, OWNER_SWEEP_NAME, OWNER_SWEEP_SCRIPT, rewriteIsoSalesRecords } from "./mikhmon-sales";

/** Client factice : route par le premier mot, enregistre tout ce qui est écrit. */
function stubClient(version: string) {
  const calls: string[][] = [];
  const isoSale = {
    ".id": "*1",
    name: "2026-10-13-|-08:15:02-|-ab12-|-500-|-10.5.50.9-|-AA:BB-|-1d-|-JOUR-|-vc-x",
    owner: "202-13",
    source: "2026-10-13",
  };
  const client = {
    async talk(words: string[]) {
      calls.push(words);
      const cmd = words[0];
      if (cmd === "/system/resource/print") {
        if (version === "") throw new Error("version illisible");
        return [{ version }];
      }
      if (cmd === "/system/scheduler/print") return []; // owner-sweep absent
      if (cmd === "/system/script/print") return [{ ...isoSale }]; // une vente ISO
      return []; // add / set
    },
    async talkBatch(commands: string[][]) {
      return Promise.allSettled(commands.map((w) => client.talk(w)));
    },
    close() {},
  };
  return { client: client as unknown as RouterOSClient, calls };
}

const addedOwnerSweep = (calls: string[][]) =>
  calls.some((w) => w[0] === "/system/scheduler/add" && w.includes(`=name=${OWNER_SWEEP_NAME}`));

test("7.24+ : planificateur de revenus posé ET vente ISO réécrite", async () => {
  const { client, calls } = stubClient("7.25.1 (stable)");
  const res = await repairSalesDisplay(client);
  assert.equal(res.ownerSweep, "added");
  assert.ok(addedOwnerSweep(calls), "le planificateur owner doit être posé sur 7.24+");
  assert.equal(res.rewritten, 1);
});

test("< 7.24 : pas de planificateur superflu, mais ventes existantes réécrites", async () => {
  const { client, calls } = stubClient("7.10.2 (stable)");
  const res = await repairSalesDisplay(client);
  assert.equal(res.ownerSweep, "skipped");
  assert.ok(!addedOwnerSweep(calls), "aucun planificateur owner sous 7.24");
  assert.equal(res.rewritten, 1);
});

test("version illisible : on s'abstient du planificateur, la réécriture tient", async () => {
  const { client, calls } = stubClient("");
  const res = await repairSalesDisplay(client);
  assert.equal(res.ownerSweep, "skipped");
  assert.ok(!addedOwnerSweep(calls));
  assert.equal(res.rewritten, 1);
});

/** Planificateur déjà posé ; RouterOS ignore sans erreur un droit que le compte n'a pas. */
function sweepClient(policy: string, accountHasPolicy: boolean) {
  const row: Record<string, string> = { ".id": "*9", "on-event": OWNER_SWEEP_SCRIPT, policy };
  const writes: string[][] = [];
  const client = {
    async talk(words: string[]) {
      if (words[0] === "/system/scheduler/print") return [{ ...row }];
      writes.push(words);
      if (accountHasPolicy) row.policy = "read,write,policy,test";
      return [];
    },
  };
  return { client: client as unknown as RouterOSClient, writes };
}

test("tâche des revenus posée sans « policy » : le droit est rendu, sans la recréer", async () => {
  const { client, writes } = sweepClient("ftp,read,write,test,sensitive", true);
  assert.equal(await ensureOwnerSweep(client), "repaired");
  assert.deepEqual(writes, [["/system/scheduler/set", "=.id=*9", "=policy=read,write,policy,test"]]);
  assert.equal(await ensureOwnerSweep(client), "present");
  assert.equal(writes.length, 1);
});

test("compte lui-même sans « policy » : pas de faux succès", async () => {
  const { client } = sweepClient("ftp,read,write,test,sensitive", false);
  assert.equal(await ensureOwnerSweep(client), "present");
});

test("tâche des revenus : ne démarre pas si une copie tourne déjà, accolades équilibrées", () => {
  assert.match(OWNER_SWEEP_SCRIPT, /^:if \(\[:len \[\/system script job find where trace~"slh-mikhmon-owner"\]\] < 2\) do=\{/);
  assert.equal(OWNER_SWEEP_SCRIPT.split("{").length, OWNER_SWEEP_SCRIPT.split("}").length);
});

test("vente que le compte n'a pas le droit d'éditer : recréée puis retirée, jamais perdue", async () => {
  const suite = "-|-08:15:02-|-ab12-|-500-|-10.5.50.9";
  const journal = new Map([
    ["*1", { name: `2026-10-13${suite}`, owner: "*sys", source: "2026-10-13" }],
    ["*2", { name: `2026-10-14${suite}`, owner: "*sys", source: "2026-10-14" }], // copie déjà posée (*3) : passage coupé
    ["*3", { name: `oct/14/2026${suite}`, owner: "oct2026", source: "oct/14/2026" }],
    ["*4", { name: `oct/15/2026${suite}`, owner: "*sys", source: "oct/15/2026" }],
    ["*5", { name: `2026-10-16${suite}`, owner: "*sys", source: "2026-10-16" }], // l'ajout échoue
  ]);
  const val = (w: string[], k: string) => w.find((x) => x.startsWith(`=${k}=`))?.slice(k.length + 2);
  const talk = async (w: string[]) => {
    const id = val(w, ".id") ?? "";
    if (w[0].endsWith("/print")) return [...journal].map(([i, r]) => ({ ".id": i, ...r }));
    if (w[0].endsWith("/set")) {
      if (val(w, "name")) throw new Error("failure: user's policy does not allow to edit this script");
      journal.get(id)!.owner = val(w, "owner")!;
    } else if (w[0].endsWith("/add")) {
      const name = val(w, "name")!;
      if (name.startsWith("oct/16")) throw new Error("failure: no space left");
      if ([...journal.values()].some((r) => r.name === name)) throw new Error("failure: item with such name already exists");
      journal.set(`*n${journal.size}`, { name, owner: val(w, "owner")!, source: val(w, "source")! });
    } else journal.delete(id);
    return [];
  };
  const client = { talk, talkBatch: async (c: string[][]) => { const out = []; for (const w of c) out.push(...(await Promise.allSettled([talk(w)]))); return out; } };
  const res = await rewriteIsoSalesRecords(client as unknown as RouterOSClient);
  assert.deepEqual(res, { total: 5, found: 4, rewritten: 3, failed: 1 });
  assert.deepEqual([...journal.values()].map((r) => `${r.name.slice(0, 11)} ${r.owner}`).sort(),
    ["2026-10-16- *sys", "oct/13/2026 oct2026", "oct/14/2026 oct2026", "oct/15/2026 oct2026"]);
});

test("ancienne tâche remplacée : son passage en cours est arrêté, pas les autres", async () => {
  const writes: string[][] = [];
  const client = { async talk(w: string[]) {
    if (w[0] === "/system/scheduler/print") return [{ ".id": "*9", "on-event": "ancien", policy: "policy" }];
    if (w[0] === "/system/script/job/print") return [{ ".id": "*a", trace: `scheduler:${OWNER_SWEEP_NAME}` }, { ".id": "*b", trace: "scheduler:1-HEURE" }];
    writes.push(w);
    return [];
  } };
  assert.equal(await ensureOwnerSweep(client as unknown as RouterOSClient), "added");
  assert.deepEqual(writes.slice(0, 2), [["/system/scheduler/remove", "=.id=*9"], ["/system/script/job/remove", "=.id=*a"]]);
  assert.equal(writes.length, 3);
  assert.match(OWNER_SWEEP_SCRIPT, /name~"\^\[a-z\]\+\/"/, "les ventes ISO ne sont pas parcourues");
});
