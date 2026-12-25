import assert from "node:assert/strict";
import { it } from "node:test";
import { pickPaidAuthorization } from "./remote-access-authorization-service";

const yearly = { id: "a", billingPeriod: "yearly" };
const monthly = { id: "b", billingPeriod: "monthly" };

it("12 mois payés sont reconnus même si l'écran est resté sur « 1 mois »", () => {
  const pick = pickPaidAuthorization([yearly], "monthly");
  assert.equal(pick?.id, "a");
  assert.equal(pick?.billingPeriod, "yearly"); // la durée payée, pas la demandée
});

it("la durée demandée passe d'abord quand elle est payée", () => {
  assert.equal(pickPaidAuthorization([yearly, monthly], "monthly")?.id, "b");
});

it("sans paiement valable, rien ne s'ouvre", () => {
  assert.equal(pickPaidAuthorization([], "monthly"), null);
  assert.equal(pickPaidAuthorization([{ billingPeriod: "inconnu" }], "monthly"), null);
});
