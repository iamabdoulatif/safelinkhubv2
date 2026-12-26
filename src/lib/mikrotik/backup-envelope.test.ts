import assert from "node:assert/strict";
import { it } from "node:test";
import { decodeSseToText } from "../ai/mistral";
import { can } from "../auth/roles";
import { encodeBackup, openBackup, sealBackup } from "./backup-envelope";

it("sauvegardes : les anciennes se lisent, les scellées seulement dans leur organisation", () => {
  let stored = "";
  const codec = { encrypt(s: string) { stored = s; return "opaque"; }, decrypt() { return stored; } };
  assert.equal(encodeBackup("YWJj", "a", "snapshot"), "YWJj");
  assert.equal(openBackup("YWJj", "a", "snapshot"), "YWJj");
  const data = sealBackup("YWJj", "a", "snapshot", codec);
  assert.equal(openBackup(data, "a", "snapshot", codec), "YWJj");
  assert.throws(() => openBackup(data, "b", "snapshot", codec));
  assert.throws(() => openBackup(data, "a", "binary", codec));
});

it("un rôle inventé n'a aucun droit", () => {
  for (const role of ["constructor", "toString", ""]) assert.equal(can(role, "routers"), false);
});

it("flux Mistral : découpé octet par octet il reste lisible, tronqué il échoue", async () => {
  const line = 'data: {"choices":[{"delta":{"content":"été"}}]}\r\n\r\n';
  const decode = (body: string) =>
    new Response(decodeSseToText(new ReadableStream<Uint8Array>({ start(c) {
      for (const b of new TextEncoder().encode(body)) c.enqueue(Uint8Array.of(b));
      c.close();
    } }))).text();
  assert.equal(await decode(line + "data: [DONE]\r\n\r\n"), "été");
  for (const data of [line, "data: {\n\n", 'data: {"error":"x"}\n\n']) await assert.rejects(decode(data));
});
