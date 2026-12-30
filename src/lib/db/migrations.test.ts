import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { MIGRATIONS } from "./migrations";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");

/** Normalise pour comparer le SQL au-delà des commentaires et des espaces. */
function normalizeSql(sql: string): string {
  return sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, "").trim())
    .filter((l) => l.length > 0)
    .join(" ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

describe("registre des migrations", () => {
  it("les identifiants sont uniques et ordonnés", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, "identifiants dupliqués");
    assert.deepEqual(ids, [...ids].sort(), "les migrations doivent être ordonnées par id");
  });

  it("aucune migration n'est vide", () => {
    for (const m of MIGRATIONS) assert.ok(m.sql.trim().length > 0, `${m.id} est vide`);
  });

  // Le SQL embarqué (joué au démarrage) et le fichier .sql (miroir humain /
  // secours manuel) ne doivent pas diverger : un correctif appliqué à l'un sans
  // l'autre reposerait un piège de dérive de schéma.
  const MIRRORS: Record<string, string> = {
    "0067_portal_customers": "add-portal-customers.sql",
    "0066_payout_commission_period": "add-payout-commission-period.sql",
    "0065_payout_commission": "add-payout-commission.sql",
    "0064_ticket_protections": "create-ticket-protections.sql",
    "0063_ticket_devices": "create-ticket-devices.sql",
    "0062_ticket_requests_followup": "add-ticket-requests-followup.sql",
    "0061_ticket_requests": "create-ticket-requests.sql",
    "0060_router_hotspot_plans_seen": "add-router-hotspot-plans-seen.sql",
    "0059_autosetup_offers": "add-autosetup-offers.sql",
    "0058_autosetup_requests": "add-autosetup-requests.sql",
    "0057_router_internet_provider": "add-router-internet-provider.sql",
    "0056_noura_incidents": "create-noura-incidents.sql",
    "0055_remote_access_activation": "add-remote-access-activation.sql",
    "0054_router_portal_noura": "add-router-portal-noura.sql",
    "0053_agent_exchanges_durable": "add-agent-exchanges-durable.sql",
    "0052_agent_exchanges": "create-agent-exchanges.sql",
    "0051_router_serial_blocked": "add-router-serial-blocked.sql",
    "0050_mikhmon_daily_sales": "create-mikhmon-daily-sales.sql",
    "0049_router_winbox_credentials": "add-router-winbox-credentials.sql",
    "0048_remote_access_expiry_notice": "add-remote-access-expiry-notice.sql",
    "0047_remote_access_expiry_grace": "grace-remote-access-expiry.sql",
    "0046_router_devices_per_profile": "add-router-devices-per-profile.sql",
    "0045_sessions_valid_from": "add-sessions-valid-from.sql",
    "0033_captive_template_account_login": "add-captive-template-account-login.sql",
    "0032_portal_flow_version": "add-portal-flow-version.sql",
    "0031_devices_per_voucher": "add-devices-per-voucher.sql",
    "0030_site_members": "create-site-members.sql",
    "0029_routers_site_id": "add-routers-site-id.sql",
    "0028_sites": "create-sites.sql",
    "0027_captive_template_package_background": "add-captive-template-package-background.sql",
    "0026_mikhmon_ui_version": "add-mikhmon-ui-version.sql",
    "0025_rearm_mikhmon_local_access": "rearm-mikhmon-local-access.sql",
    "0024_mikhmon_local_access": "add-mikhmon-local-access.sql",
    "0023_mikhmon_container_inventory": "add-mikhmon-container-inventory.sql",
    "0022_portal_order_provider": "add-portal-order-provider.sql",
    "0020_multiwan_premium": "add-multiwan-premium.sql",
    "0018_org_telegram": "add-org-telegram.sql",
    "0017_traffic_history": "add-traffic-history.sql",
    "0001_link_usage": "add-link-usage.sql",
    "0002_zone_per_client": "add-zone-per-client.sql",
    "0003_roaming_previous_macs": "add-roaming-previous-macs.sql",
    "0004_router_location": "add-router-location.sql",
    "0005_router_quota_guard": "add-quota-guard.sql",
    "0006_router_content_filter": "add-router-content-filter.sql",
    "0007_router_vpn_quota_and_package_cap": "add-router-vpn-quota-and-package-cap.sql",
    "0008_router_portal_repaired_at": "add-router-portal-repaired-at.sql",
    "0013_router_mikhmon_admin_password": "add-router-mikhmon-admin-password.sql",
  };
  for (const [id, file] of Object.entries(MIRRORS)) {
    it(`${id} : le miroir scripts/${file} correspond`, () => {
      const embedded = normalizeSql(MIGRATIONS.find((m) => m.id === id)!.sql);
      const mirror = normalizeSql(readFileSync(join(repoRoot, "scripts", file), "utf8"));
      assert.equal(mirror, embedded);
    });
  }
});
