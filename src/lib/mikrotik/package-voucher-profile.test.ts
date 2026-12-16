import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { devicesForProfile } from "@/lib/org/devices-rules";
import { forfaitProfiles, voucherProfileForPackage } from "./package-voucher-profile";

describe("appareils par code : routeur et forfait", () => {
  it("le forfait du routeur l'emporte, puis le routeur, puis l'organisation", () => {
    assert.equal(devicesForProfile({ "01-JOUR": 3, "*": 2 }, "01-JOUR", 5), 3);
    assert.equal(devicesForProfile({ "01-JOUR": 3, "*": 2 }, "01-MOIS", 5), 2);
    assert.equal(devicesForProfile({ "01-JOUR": 3 }, "01-MOIS", 5), 5);
    assert.equal(devicesForProfile(null, "01-JOUR", 5), 5);
  });

  it("vise le profil vendu sans déborder sur un autre forfait", () => {
    const jour = { name: "01-JOUR", durationValue: 1, durationUnit: "Days" };
    const vip = { name: "01-JOUR-VIP", durationValue: 1, durationUnit: "Days" };
    const pass = { name: "Pass journée", durationValue: 1, durationUnit: "Days" };
    assert.deepEqual(forfaitProfiles("01-JOUR", [jour, vip]), ["01-JOUR"]);
    assert.deepEqual(forfaitProfiles("01-JOUR-VIP", [jour, vip]), ["01-JOUR-VIP"]);
    assert.deepEqual(forfaitProfiles("Pass journée", [pass]), ["Pass journée", "01-JOUR"]);
    assert.deepEqual(forfaitProfiles("inconnu", [jour]), []);
  });
});

describe("profil voucher roaming", () => {
  it("isole le profil RouterOS d'un groupe et applique ses débits", () => {
    const profile = voucherProfileForPackage(1, "Days", 300, {
      name: "ROAM-A1B2-01-JOUR",
      uploadMbps: 2,
      downloadMbps: 5,
    });

    assert.equal(profile?.name, "ROAM-A1B2-01-JOUR");
    assert.equal(profile?.rateLimit, "2M/5M");
    assert.match(profile?.onLogin ?? "", /,300,1d,300,/);
    assert.match(profile?.monitorOnEvent ?? "", /profile="ROAM-A1B2-01-JOUR"/);
  });
});
