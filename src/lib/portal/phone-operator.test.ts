import assert from "node:assert/strict";
import { test } from "node:test";
import { ciOperatorOfPhone, phoneOperatorMismatch } from "./phone-operator";

test("préfixes CI : 01 Moov, 05 MTN, 07 Orange", () => {
  assert.equal(ciOperatorOfPhone("2250102030405"), "moov_money");
  assert.equal(ciOperatorOfPhone("+225 05 05 59 20 52"), "mtn_money");
  assert.equal(ciOperatorOfPhone("2250709100552"), "orange_money");
  assert.equal(ciOperatorOfPhone("22507091005"), null); // longueur
  assert.equal(ciOperatorOfPhone("2370709100552"), null); // autre pays
});

test("Moov avec un numéro Orange : message clair ; numéro du bon opérateur ou Wave : rien", () => {
  assert.equal(
    phoneOperatorMismatch("moov_money", "2250709100552"),
    "Le 0709100552 est un numéro Orange : pour payer par Moov Money, saisissez votre numéro Moov (01…).",
  );
  assert.equal(phoneOperatorMismatch("moov_money", "2250102030405"), null);
  assert.equal(phoneOperatorMismatch("wave", "2250709100552"), null);
  assert.equal(phoneOperatorMismatch("mtn_money", "2370709100552"), null);
});
