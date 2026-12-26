import assert from "node:assert/strict";
import { test } from "node:test";
import { jobEntry } from "./journal";

const job = (over: object) => jobEntry({ id: "j", status: "done", progress: null, error: null, at: new Date(0), ...over });

test("le journal ne dit réussi que ce qui l'est", () => {
  assert.equal(job({ progress: { phase: "autosetup", result: { success: true } } })?.title, "Installation terminée");
  const ko = job({ progress: { phase: "autosetup", result: { success: false, error: "SSID refusé" } } });
  assert.equal(ko?.title, "Installation interrompue");
  assert.equal(ko?.detail, "SSID refusé");
  assert.equal(job({ progress: { phase: "autosetup", result: { firmwareUpdating: true } } })?.title, "Mise à jour de RouterOS");
  assert.equal(job({ status: "running" }), null);
  assert.equal(job({ progress: { phase: "done", backup: {} } }), null, "la sauvegarde figure déjà");
  assert.equal(job({ status: "error", progress: { phase: "backup" }, error: "x" })?.title, "Sauvegarde interrompue");
});
