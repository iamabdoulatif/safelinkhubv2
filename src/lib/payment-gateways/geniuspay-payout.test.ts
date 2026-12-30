import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPayout,
  findPayoutByReference,
  parsePayout,
  parseWalletBalance,
  payoutErrorMessage,
} from "./geniuspay-payout";

test("réponse payout (racine ou data) → enregistrement", () => {
  assert.deepEqual(parsePayout({ id: "po_1", status: "PROCESSING", fee: 50 }), {
    id: "po_1",
    status: "processing",
    fee: 50,
    failureReason: null,
  });
  assert.equal(parsePayout({ data: { id: "po_2", status: "failed", failure_reason: "x" } })?.failureReason, "x");
  assert.equal(parsePayout({ status: "pending" }), null);
});

test("solde du wallet : forme non documentée lue défensivement", () => {
  assert.equal(parseWalletBalance({ data: { available: 12500 } }), 12500);
  assert.equal(parseWalletBalance({ balance: "3000" }), 3000);
  assert.equal(parseWalletBalance({ data: {} }), null);
});

test("erreurs payout lisibles (402, 423, message API conservé)", () => {
  assert.match(payoutErrorMessage(402, null), /insuffisant/);
  assert.match(payoutErrorMessage(423, { error: "held" }), /vérification.*\(held\)/);
  assert.equal(payoutErrorMessage(400, { message: "phone invalid" }), "phone invalid");
});

test("createPayout : Bearer, corps doc § 8, idempotence = référence", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "po_9", status: "pending", fee: 25 }), { status: 201 });
  }) as unknown as typeof fetch;
  const r = await createPayout(
    "pk_payout_x",
    { reference: "ref-1", amount: 5000, currency: "XOF", countryCode: "CI", kind: "mobile_money" as const, phone: "+2250700000000", operator: "orange_money" },
    fakeFetch,
  );
  assert.deepEqual(r, { ok: true, payout: { id: "po_9", status: "pending", fee: 25, failureReason: null } });
  const { url, init } = seen as unknown as { url: string; init: RequestInit };
  assert.equal(url, "https://api.geniuspay.ci/v2/payouts");
  const h = init.headers as Record<string, string>;
  assert.equal(h.Authorization, "Bearer pk_payout_x");
  assert.equal(h["Idempotency-Key"], "ref-1");
  const body = JSON.parse(String(init.body));
  assert.equal(body.amount, 5000);
  assert.equal(body.currency, "XOF");
  assert.deepEqual(body.beneficiary, {
    type: "mobile_money",
    country_code: "CI",
    phone_number: "+2250700000000",
    operator: "orange_money",
  });
});

test("createPayout : 402 net = pas ambigu, pas de reprise ; 5xx = ambigu après reprises", async () => {
  let calls = 0;
  const f402 = (async () => {
    calls++;
    return new Response(JSON.stringify({ error: "insufficient" }), { status: 402 });
  }) as unknown as typeof fetch;
  const r1 = await createPayout("k", { reference: "r", amount: 100, currency: "XOF", countryCode: "CI", kind: "mobile_money" as const, phone: "+2250700000000", operator: "wave" }, f402);
  assert.equal(r1.ok, false);
  assert.equal((r1 as { ambiguous: boolean }).ambiguous, false);
  assert.equal(calls, 1);

  calls = 0;
  const f502 = (async () => {
    calls++;
    return new Response("<html>", { status: 502 });
  }) as unknown as typeof fetch;
  const r2 = await createPayout("k", { reference: "r", amount: 100, currency: "XOF", countryCode: "CI", kind: "mobile_money" as const, phone: "+2250700000000", operator: "wave" }, f502);
  assert.equal((r2 as { ambiguous: boolean }).ambiguous, true);
  assert.equal(calls, 3);
});

test("createPayout : carte Djamo → type djamo, sans opérateur", async () => {
  let body: Record<string, unknown> = {};
  const f = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ id: "po_d", status: "pending" }), { status: 201 });
  }) as unknown as typeof fetch;
  await createPayout(
    "k",
    { reference: "r", amount: 1000, currency: "XOF", countryCode: "CI", kind: "card", phone: "+2250700000000", operator: "djamo" },
    f,
  );
  assert.deepEqual(body.beneficiary, { type: "djamo", country_code: "CI", phone_number: "+2250700000000" });
});

const INPUT = { reference: "r", amount: 100, currency: "XOF", countryCode: "CI", kind: "mobile_money" as const, phone: "+2250700000000", operator: "wave" };
/** Répond dans l'ordre ; `null` = coupure réseau. */
const scripted = (steps: (null | [number, unknown])[]) => {
  let i = 0;
  return (async () => {
    const step = steps[Math.min(i++, steps.length - 1)];
    if (!step) throw new Error("coupure");
    return new Response(JSON.stringify(step[1]), { status: step[0] });
  }) as unknown as typeof fetch;
};

test("createPayout : un refus APRÈS une coupure reste ambigu (le 1er envoi a pu débiter)", async () => {
  for (const status of [402, 409, 422]) {
    const r = await createPayout("k", INPUT, scripted([null, [status, { error: "non" }]]));
    assert.ok(!r.ok && r.ambiguous, `HTTP ${status}`);
  }
  const net = await createPayout("k", INPUT, scripted([[409, { error: "wallet non configuré" }]]));
  assert.ok(!net.ok && !net.ambiguous);
});

test("createPayout : 423 (retenu par GeniusPay) = ambigu, il peut encore partir", async () => {
  const r = await createPayout("k", INPUT, scripted([[423, { error: "held" }]]));
  assert.ok(!r.ok && r.ambiguous);
});

test("statut GeniusPay inattendu : jamais bloqué hors du suivi", () => {
  assert.equal(parsePayout({ id: "a", status: "completed" })?.status, "succeeded");
  assert.equal(parsePayout({ id: "a", status: "queued" })?.status, "processing");
  assert.equal(parsePayout({ id: "a", status: "reversed" })?.status, "reversed");
});

test("findPayoutByReference : référence exacte, sinon null ; erreur ≠ absent", async () => {
  const rows = [{ id: "po_1", reference: "autre", status: "succeeded" }, { id: "po_2", reference: "r", status: "failed", fee: 0 }];
  for (const body of [rows, { data: rows }, { payouts: rows }, { data: { items: rows } }]) {
    const r = await findPayoutByReference("k", "r", scripted([[200, body]]));
    assert.ok(r.ok && r.payout?.id === "po_2" && r.payout.status === "failed");
  }
  assert.deepEqual(await findPayoutByReference("k", "x", scripted([[200, { data: rows }]])), { ok: true, payout: null });
  assert.equal((await findPayoutByReference("k", "r", scripted([[200, { bizarre: 1 }]]))).ok, false);
  assert.equal((await findPayoutByReference("k", "r", scripted([null]))).ok, false);
});
