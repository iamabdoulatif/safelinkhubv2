import assert from "node:assert/strict";
import { it } from "node:test";
import { getVpnQuotaStatus } from "@/lib/billing/vpn-quota";
import { stillCoveredUntil, willClose } from "./expiry";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const LATER = new Date("2027-03-01T00:00:00.000Z");
const quota = (vpnQuotaMode: string | null, vpnQuotaExpiresAt: Date | null = null) =>
  getVpnQuotaStatus({ vpnQuotaMode, vpnQuotaExpiresAt }, NOW);

it("ferme un accès que rien ne couvre", () => {
  assert.equal(stillCoveredUntil(quota("default"), null), undefined);
  assert.equal(stillCoveredUntil(quota("free_until", new Date("2026-12-01")), null), undefined);
  assert.equal(stillCoveredUntil(quota("paid"), null), undefined);
});

it("garde un accès couvert par un quota gratuit ou un accès temporaire", () => {
  assert.equal(stillCoveredUntil(quota("unlimited"), null), null);
  assert.deepEqual(stillCoveredUntil(quota("free_until", LATER), null), LATER);
  assert.deepEqual(stillCoveredUntil(quota("default"), LATER), LATER);
});

it("rappelle seulement les accès qui seront vraiment fermés", () => {
  const end = new Date("2026-12-23T12:00:00.000Z");
  assert.equal(willClose(undefined, end), true);
  assert.equal(willClose(end, end), true); // la couverture finit le même jour
  assert.equal(willClose(LATER, end), false);
  assert.equal(willClose(null, end), false);
});
