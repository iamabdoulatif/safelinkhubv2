import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMikrotikLabel } from "./label-parse";
import { markdownToText } from "./label-ocr";

// Valeurs INVENTÉES : jamais celles d'une vraie étiquette.
const LABEL = ["hAP ax3", "ID: C53UiG+5HPaxD2HPaxD", "E01: 02:00:00:00:00:01", "SN: TEST12345XY", "User: admin", "Password: QWERTY2345", "Wi-Fi key: ZXCVB98765"];

test("étiquette en lignes simples", () => {
  const label = parseMikrotikLabel(LABEL.join("\n"));
  assert.equal(label.model, "hAP ax3");
  assert.equal(label.username, "admin");
  assert.equal(label.password, "QWERTY2345");
  assert.equal(label.wifiKey, "ZXCVB98765");
  assert.equal(label.serial, "TEST12345XY");
  assert.deepEqual(label.macs, ["02:00:00:00:00:01"]);
});

test("sortie Markdown de l'OCR (tableau, gras) : mêmes valeurs", () => {
  const md = ["# hAP ax3", "| **User** | admin |", "| **Password:** | QWERTY2345 |", "**Wi-Fi key**: ZXCVB98765"].join("\n");
  const label = parseMikrotikLabel(markdownToText(md));
  assert.equal(label.username, "admin");
  assert.equal(label.password, "QWERTY2345");
  assert.equal(label.wifiKey, "ZXCVB98765");
});
