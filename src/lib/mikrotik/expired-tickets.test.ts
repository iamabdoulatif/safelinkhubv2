import assert from "node:assert/strict";
import { test } from "node:test";
import type { RouterOSClient } from "./client";
import { expiredTickets, previewExpiredTickets, removeExpiredTickets, ticketsParProfil } from "./expired-tickets";

const now = new Date("2026-12-24T14:00:00Z");
const users: Record<string, string>[] = [
  { ".id": "*1", name: "perime", comment: "dec/24/2026 13:59:59" },
  { ".id": "*2", name: "perime-iso", comment: "2026-12-01 10:00:00 debut 2026-11-30" },
  { ".id": "*3", name: "encore-bon", comment: "dec/24/2026 14:00:01" },
  { ".id": "*4", name: "jamais-vendu", comment: "vc-482-12.01.26-bar" },
  { ".id": "*5", name: "sans-date", comment: "" },
  { ".id": "*6", name: "date-corrompue", comment: "jan/02/sep/  21:40:3" },
  { ".id": "*7", name: "default-trial", comment: "jan/01/2020 00:00:00", default: "true" },
];

test("seuls les tickets dont la date est passée, dans les deux formats de date", () => {
  for (const clock of [{ date: "2026-12-24", time: "14:00:00" }, { date: "dec/24/2026", time: "14:00:00" }]) {
    assert.deepEqual(expiredTickets(users, clock, now)?.map((u) => u.name), ["perime", "perime-iso"]);
  }
});

test("comptés par profil : chaque ticket une seule fois", () => {
  const clock = { date: "2026-12-24", time: "14:00:00" };
  const lot: Record<string, string>[] = [
    ...users.map((u) => ({ ...u, profile: "01-JOUR" })),
    { profile: "05-JOURS", comment: "vc-1-12.01.26-x", uptime: "0s", disabled: "true" },
    { profile: "05-JOURS", comment: "note", uptime: "3h" },
    { profile: "05-JOURS", comment: "", dynamic: "true" },
  ];
  assert.deepEqual(ticketsParProfil(lot, clock, now), [
    { profil: "01-JOUR", total: 6, jamais_utilises: 3, en_cours: 1, expires: 2, utilises_sans_date: 0, desactives: 0 },
    { profil: "05-JOURS", total: 2, jamais_utilises: 1, en_cours: 0, expires: 0, utilises_sans_date: 1, desactives: 1 },
  ]);
  const [faux] = ticketsParProfil(lot, undefined, now);
  assert.deepEqual([faux.expires, faux.en_cours, faux.total], [null, 3, 6]);
});

test("horloge du routeur fausse ou illisible : rien n'est supprimé", () => {
  assert.equal(expiredTickets(users, { date: "2027-03-01", time: "14:00:00" }, now), null);
  assert.equal(expiredTickets(users, { date: "jan/02/1970", time: "00:00:10" }, now), null);
  assert.equal(expiredTickets(users, undefined, now), null);
});

test("paquet refusé : repris un par un, sessions et cookies des seuls périmés", async () => {
  const sent: string[] = [];
  const clock = new Date();
  const client = {
    async talk(words: string[]) {
      const [cmd, arg = ""] = words;
      if (cmd.endsWith("/remove")) {
        sent.push(`${cmd} ${arg}`);
        // Le premier ticket vient d'être balayé par le routeur ; le second est refusé.
        if (arg === "=.id=*1,*2" || arg === "=.id=*1") throw new Error("no such item (4)");
        if (arg === "=.id=*2") throw new Error("not enough permissions (9)");
        return [];
      }
      if (cmd === "/system/clock/print") return [{ date: clock.toISOString().slice(0, 10), time: clock.toISOString().slice(11, 19) }];
      if (cmd === "/ip/hotspot/user/print") return [{ ...users[0], comment: "dec/01/2026 10:00:00" }, users[1], users[3]];
      if (cmd === "/system/resource/print") return [{ "free-memory": String(40 * 1_048_576) }];
      return [{ ".id": "*A", user: "perime" }, { ".id": "*B", user: "encore-bon" }];
    },
  } as unknown as RouterOSClient;
  assert.deepEqual(await removeExpiredTickets(client), { found: 2, removed: 1, freeBefore: 40, freeAfter: 40 });
  assert.deepEqual(sent, [
    "/ip/hotspot/user/remove =.id=*1,*2",
    "/ip/hotspot/user/remove =.id=*1",
    "/ip/hotspot/user/remove =.id=*2",
    "/ip/hotspot/active/remove =.id=*A",
    "/ip/hotspot/cookie/remove =.id=*A",
  ]);
});

test("l'aperçu montre ce qui partirait, sans rien écrire", async () => {
  const sent: string[] = [];
  const clock = new Date();
  const client = {
    async talk([cmd]: string[]) {
      sent.push(cmd);
      if (cmd === "/system/clock/print") return [{ date: clock.toISOString().slice(0, 10), time: clock.toISOString().slice(11, 19) }];
      if (cmd === "/ip/hotspot/user/print") return [{ ...users[0], comment: "dec/02/2026 10:00:00", profile: "1H" }, users[1], users[3]];
      return [{ user: "perime" }];
    },
  } as unknown as RouterOSClient;
  assert.deepEqual(await previewExpiredTickets(client), {
    total: 2,
    connectes: 1,
    tickets: [
      { nom: "perime-iso", forfait: "", fin: "2026-12-01T10:00:00.000Z", connecte: false },
      { nom: "perime", forfait: "1H", fin: "2026-12-02T10:00:00.000Z", connecte: true },
    ],
  });
  assert.ok(sent.every((c) => c.endsWith("/print")));
});
