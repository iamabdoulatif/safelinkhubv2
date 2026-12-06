import assert from "node:assert/strict";
import test from "node:test";
import { operatorGoesToGenius, pickPortalGateway, type PortalGateway } from "./router-gateway";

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

test("aucune passerelle active → null", () => {
  assert.equal(pickPortalGateway("saspay", set()), null);
});

test("zone SasPay : Orange/MTN/Moov chez Genius Pay (apps), Wave reste chez SasPay", () => {
  const both = set("saspay", "genius_pay");
  for (const m of ["orange_money", "mtn_money", "moov_money"]) assert.equal(operatorGoesToGenius("saspay", m, both), true);
  assert.equal(operatorGoesToGenius("saspay", "wave", both), false);
  assert.equal(operatorGoesToGenius("saspay", "orange_money", set("saspay")), false);
  assert.equal(operatorGoesToGenius("genius_pay", "orange_money", both), false);
});
