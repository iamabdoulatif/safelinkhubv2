import assert from "node:assert/strict";
import { it } from "node:test";
import { MAX_INSTALL_ATTEMPTS, nextInstallStep, parseSetupSnapshot, setupState, unattendedOptions } from "./autosetup-request";
import type { DetectedRouter } from "./device-detect";

const device = { supportsContainers: true, hasWifi: true, usbToErase: { slot: "usb1", fs: "fat32" } } as DetectedRouter;
const network = { hotspotAddress: "10.0.0.1", hotspotPrefixBits: 8 };
const setup = { hotspotName: "ALDJOUMA-WIFI", ssid: "ALDJOUMA WIFI", formatUsb: true, usbToErase: { slot: "usb1", fs: "fat32" } };

it("une clé USB n'est effacée que si c'est celle de l'accord", () => {
  assert.equal(unattendedOptions(setup, network, device, true).formatUsb, true);
  assert.equal(unattendedOptions({ ...setup, usbToErase: { slot: "usb1", fs: "ntfs" } }, network, device, true).formatUsb, false);
  assert.equal(unattendedOptions({ ...setup, usbToErase: undefined }, network, device, true).formatUsb, false);
});

it("le tarif sans conteneur n'installe pas MikHmon", () => {
  assert.equal(unattendedOptions(setup, network, device, false).supportsContainers, false);
  assert.equal(unattendedOptions(setup, network, device, true).supportsContainers, true);
});

it("des réglages illisibles ou sans nom ne s'installent pas", () => {
  for (const raw of [null, "", "{", "[]", "{}", '{"hotspotName":"  "}', '{"hotspotName":"A","ssid":5}', '{"hotspotName":"A","customProfiles":{}}']) {
    assert.equal(parseSetupSnapshot(raw), null, String(raw));
  }
  assert.equal(parseSetupSnapshot('{"hotspotName":"A"}')?.hotspotName, "A");
});

it("suite d'une installation : succès, attente, reprise bornée", () => {
  const job = (status: string, result: object | null = null, error: string | null = null) => ({ status, error, result });
  assert.equal(nextInstallStep(job("running"), false, 1, false).status, "installing");
  assert.equal(nextInstallStep(job("done", { success: true }), true, 1, false).status, "completed");
  assert.equal(nextInstallStep(job("done", { success: true }), false, 1, true).status, "dualwan");
  // Serveur redémarré, puis RouterOS en mise à jour : on reprend…
  assert.equal(nextInstallStep(job("running"), true, 1, false).status, "waiting_router");
  assert.equal(nextInstallStep(job("done", { firmwareUpdating: true }), false, 2, false).status, "waiting_router");
  // … mais pas sans fin.
  assert.equal(nextInstallStep(job("done", { firmwareUpdating: true }), false, MAX_INSTALL_ATTEMPTS, false).status, "failed");
  // Routeur muet : on attend, quel que soit le nombre de passages.
  assert.equal(nextInstallStep(job("error", { error: "Le routeur ne répond pas : délai" }), false, 9, false).status, "waiting_router");
  // Refus net : inutile d'insister.
  assert.deepEqual(nextInstallStep(job("error", { error: "Numéro de série déjà pris." }), false, 1, false), { status: "failed", error: "Numéro de série déjà pris." });
});

it("l'état affiché suit ce qui est enregistré", () => {
  const row = { status: "pending", paymentReference: null, installStatus: "queued", consumedAt: null };
  assert.equal(setupState(row), "awaiting_admin");
  assert.equal(setupState({ ...row, paymentReference: "x" }), "awaiting_payment");
  assert.equal(setupState({ ...row, status: "approved" }), "queued");
  assert.equal(setupState({ ...row, status: "approved", consumedAt: new Date() }), "completed");
  assert.equal(setupState({ ...row, installStatus: null }), null);
  assert.equal(setupState({ ...row, status: "rejected" }), "rejected");
});
