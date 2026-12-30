import assert from "node:assert/strict";
import test from "node:test";
import { operatorGoesToGenius, pickPortalGateway, portalRoute, type PortalGateway } from "./router-gateway";

const set = (...g: PortalGateway[]) => new Set(g);

test("la zone suit la passerelle qu'on lui a choisie", () => {
  assert.equal(pickPortalGateway("genius_pay", set("saspay", "genius_pay")), "genius_pay");
  assert.equal(pickPortalGateway("saspay", set("saspay", "genius_pay")), "saspay");
});

test("automatique = SasPay s'il est activé, sinon GeniusPay (comportement d'origine)", () => {
  assert.equal(pickPortalGateway(null, set("saspay", "genius_pay")), "saspay");
  assert.equal(pickPortalGateway(null, set("genius_pay")), "genius_pay");
});

test("une passerelle choisie mais désactivée retombe sur une passerelle active", () => {
  assert.equal(pickPortalGateway("saspay", set("genius_pay")), "genius_pay");
  assert.equal(pickPortalGateway("genius_pay", set("saspay")), "saspay");
  assert.equal(pickPortalGateway("inconnue", set("genius_pay")), "genius_pay");
});

test("SebPay : pris seulement si choisi, ou seul actif", () => {
  assert.equal(pickPortalGateway("sebpay", set("saspay", "genius_pay", "sebpay")), "sebpay");
  assert.equal(pickPortalGateway(null, set("saspay", "genius_pay", "sebpay")), "saspay");
  assert.equal(pickPortalGateway(null, set("genius_pay", "sebpay")), "genius_pay");
  assert.equal(pickPortalGateway(null, set("sebpay")), "sebpay");
});

test("zone SebPay : ses quatre opérateurs restent chez lui, carte et Djamo chez Genius Pay", () => {
  const all = set("saspay", "genius_pay", "sebpay");
  for (const m of ["wave", "orange_money", "mtn_money", "moov_money"]) {
    assert.equal(operatorGoesToGenius("sebpay", m, all), false);
    assert.equal(portalRoute("sebpay", m, all, true).via, "sebpay");
  }
  assert.equal(operatorGoesToGenius("sebpay", "card", all), true);
  assert.equal(operatorGoesToGenius("sebpay", "djamo", all, true), true);
  assert.equal(operatorGoesToGenius("sebpay", "card", set("sebpay")), false);
  assert.deepEqual(portalRoute("sebpay", "card", set("sebpay"), false), { via: "sebpay", experience: "none" });
});

test("aucune passerelle active → null", () => {
  assert.equal(pickPortalGateway("saspay", set()), null);
});

test("zone SasPay : Orange chez Genius Pay (app), MTN/Moov/Wave restent chez SasPay", () => {
  const both = set("saspay", "genius_pay");
  assert.equal(operatorGoesToGenius("saspay", "orange_money", both), true);
  assert.equal(operatorGoesToGenius("saspay", "djamo", both), true);
  assert.equal(operatorGoesToGenius("saspay", "card", both), true); // SasPay ne prend pas les cartes
  for (const m of ["wave"]) assert.equal(operatorGoesToGenius("saspay", m, both), false);
  // Moov refusé par SasPay (07/12/2026) → Genius Pay, y compris en fenêtre Android.
  assert.equal(operatorGoesToGenius("saspay", "moov_money", both), true);
  assert.equal(operatorGoesToGenius("saspay", "moov_money", both, true), true);
  assert.equal(operatorGoesToGenius("saspay", "moov_money", set("saspay")), false);
  assert.equal(operatorGoesToGenius("saspay", "mtn_money", both), true);
  assert.equal(operatorGoesToGenius("saspay", "mtn_money", both, true), true);
  assert.equal(operatorGoesToGenius("saspay", "mtn_money", set("saspay")), false);
  assert.equal(operatorGoesToGenius("saspay", "orange_money", set("saspay")), false);
  assert.equal(operatorGoesToGenius("genius_pay", "orange_money", both), false);
  // Fenêtre Wi-Fi Android : Orange reste chez SasPay (code #144*82# via tel:).
  assert.equal(operatorGoesToGenius("saspay", "orange_money", both, true), false);
  assert.equal(operatorGoesToGenius("saspay", "djamo", both, true), true);
});

test("vue par moyen : ce que voit le client selon la zone", () => {
  const both = set("saspay", "genius_pay");
  assert.deepEqual(portalRoute("saspay", "wave", both, true), { via: "saspay", experience: "app" });
  assert.deepEqual(portalRoute("saspay", "orange_money", both, true), { via: "genius_pay", experience: "app" });
  assert.deepEqual(portalRoute("saspay", "orange_money", set("saspay"), false), { via: "saspay", experience: "code" });
  assert.deepEqual(portalRoute("saspay", "mtn_money", both, true), { via: "genius_pay", experience: "push" });
  assert.deepEqual(portalRoute("saspay", "mtn_money", set("saspay"), true), { via: "saspay", experience: "push" });
  assert.deepEqual(portalRoute("saspay", "card", both, true), { via: "genius_pay", experience: "card" });
  assert.deepEqual(portalRoute("saspay", "card", set("saspay"), false), { via: "saspay", experience: "none" });
  assert.deepEqual(portalRoute("genius_pay", "mtn_money", both, true), { via: "genius_pay", experience: "push" });
  assert.deepEqual(portalRoute("genius_pay", "djamo", set("genius_pay"), false), { via: "genius_pay", experience: "none" });
  assert.deepEqual(portalRoute(null, "wave", set(), false), { via: null, experience: "none" });
});

test("PayDunya : en dernier en automatique ; garde tout sauf la carte si Genius Pay est actif", () => {
  assert.equal(pickPortalGateway("paydunya", set("saspay", "genius_pay", "paydunya")), "paydunya");
  assert.equal(pickPortalGateway(null, set("feexpay", "paydunya")), "feexpay");
  assert.equal(pickPortalGateway(null, set("paydunya")), "paydunya");
  const all = set("saspay", "genius_pay", "paydunya");
  for (const m of ["wave", "orange_money", "mtn_money", "moov_money", "djamo"]) {
    assert.deepEqual(portalRoute("paydunya", m, all, true), { via: "paydunya", experience: "web" }, m);
  }
  assert.equal(portalRoute("paydunya", "card", all, true).via, "genius_pay");
  assert.deepEqual(portalRoute("paydunya", "card", set("paydunya"), false), { via: "paydunya", experience: "card" });
});

test("FeexPay : en dernier en automatique ; garde Djamo, laisse la carte à Genius Pay", () => {
  assert.equal(pickPortalGateway("feexpay", set("saspay", "genius_pay", "sebpay", "feexpay")), "feexpay");
  assert.equal(pickPortalGateway(null, set("sebpay", "feexpay")), "sebpay");
  assert.equal(pickPortalGateway(null, set("feexpay")), "feexpay");
  const all = set("saspay", "genius_pay", "sebpay", "feexpay");
  for (const android of [false, true]) {
    for (const m of ["wave", "orange_money", "mtn_money", "moov_money", "djamo"]) {
      assert.equal(operatorGoesToGenius("feexpay", m, all, android), false, m);
    }
    assert.equal(operatorGoesToGenius("feexpay", "card", all, android), true);
  }
  assert.deepEqual(portalRoute("feexpay", "mtn_money", all, true), { via: "feexpay", experience: "push" });
  assert.deepEqual(portalRoute("feexpay", "card", set("feexpay"), false), { via: "feexpay", experience: "none" });
});
