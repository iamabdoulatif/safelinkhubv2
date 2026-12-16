import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { isKapsoSignatureValid } from "./kapso-webhook";

test("n'accepte que le corps signé avec le bon secret", () => {
  const body = '{"message":{"text":{"body":"Bonjour"}}}';
  const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(isKapsoSignatureValid(body, sig, "s3cret"), true);
  assert.equal(isKapsoSignatureValid(body + " ", sig, "s3cret"), false);
  assert.equal(isKapsoSignatureValid(body, sig, "autre"), false);
  assert.equal(isKapsoSignatureValid(body, sig, undefined), false);
  assert.equal(isKapsoSignatureValid(body, null, "s3cret"), false);
});
