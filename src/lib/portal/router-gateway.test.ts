import assert from "node:assert/strict";
import test from "node:test";
import { pickPortalGateway, type PortalGateway } from "./router-gateway";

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
