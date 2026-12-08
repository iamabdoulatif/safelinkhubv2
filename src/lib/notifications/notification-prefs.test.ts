import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeNotificationPrefs, normalizeAlertPhone, parseNotificationForm } from "./notification-prefs";

test("jamais réglé → e-mail seul, comme avant la page Notifications", () => {
  const p = normalizeNotificationPrefs(null);
  for (const a of Object.values(p.alerts)) assert.deepEqual(a, { email: true, sms: false, whatsapp: false });
  assert.equal(p.phone, null);
});

test("l'e-mail des retraits ne se coupe pas", () => {
  assert.equal(normalizeNotificationPrefs({ alerts: { payouts: { email: false } } }).alerts.payouts.email, true);
  const fd = new FormData();
  fd.set("router_offline:sms", "on");
  fd.set("phone", "+225 07 00 00 00 00");
  const { prefs, error } = parseNotificationForm(fd);
  assert.equal(error, undefined);
  assert.equal(prefs.alerts.payouts.email, true);
  assert.equal(prefs.alerts.router_offline.email, false);
  assert.equal(prefs.alerts.router_offline.sms, true);
  assert.equal(prefs.phone, "2250700000000");
});

test("SMS coché sans numéro valide → refusé", () => {
  const fd = new FormData();
  fd.set("conversion_drop:sms", "on");
  assert.ok(parseNotificationForm(fd).error);
  fd.set("phone", "0700");
  assert.ok(parseNotificationForm(fd).error);
  assert.equal(normalizeAlertPhone("00225 0700000000"), "2250700000000");
});

test("toWhatsappAlertParam : sans préfixe, sur une ligne, borné", async () => {
  const { toWhatsappAlertParam } = await import("./notification-prefs");
  assert.equal(toWhatsappAlertParam("SafeLinkHub : R1 est hors ligne."), "R1 est hors ligne.");
  assert.equal(toWhatsappAlertParam("SafeLinkHub — Retrait versé."), "Retrait versé.");
  assert.equal(toWhatsappAlertParam("a\n\tb      c"), "a b c");
  assert.equal(toWhatsappAlertParam("x".repeat(2000)).length, 900);
});
