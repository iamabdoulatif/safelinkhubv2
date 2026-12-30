import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaydunyaCharge, getPaydunyaBalances, getPaydunyaStatus, paydunyaChannel } from "./paydunya";

const ORDER = "0f3c1a52-7b1e-4c7a-9d3e-2a6b8c4d5e6f";
const creds = { masterKey: "m", privateKey: "live_private_x", token: "t" };
const input = {
  orderId: ORDER,
  amountFcfa: 200,
  method: "wave",
  phone: "+2250700000000",
  description: "Forfait 1 JOUR — WiFi",
  storeName: "HSPT",
  returnUrl: "https://safelinkhub.io/portal/paid?orderId=o&text=%2310160f",
  callbackUrl: "https://safelinkhub.io/api/payments/paydunya/webhook?org=o",
};

/** Faux PayDunya : une réponse, garde l'appel. */
function fake(json: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("moyen PayDunya selon le pays du numéro", () => {
  assert.equal(paydunyaChannel("orange_money", "+2250700000000"), "orange-money-ci");
  assert.equal(paydunyaChannel("wave", "+221770000000"), "wave-senegal");
  assert.equal(paydunyaChannel("card", "+2250700000000"), "card");
  assert.equal(paydunyaChannel("wave", "+22990000000"), null);
});

test("facture : trois clés, un seul moyen, commande et adresses transmises", async () => {
  const { f, calls } = fake({ response_code: "00", response_text: "https://app.paydunya.com/checkout/invoice/abc", token: "abc" });
  assert.deepEqual(await createPaydunyaCharge(creds, input, f), {
    ok: true,
    reference: "abc",
    checkoutUrl: "https://app.paydunya.com/checkout/invoice/abc",
  });
  assert.equal(calls[0].url, "https://app.paydunya.com/api/v1/checkout-invoice/create");
  const h = calls[0].init.headers as Record<string, string>;
  assert.deepEqual([h["PAYDUNYA-MASTER-KEY"], h["PAYDUNYA-PRIVATE-KEY"], h["PAYDUNYA-TOKEN"]], ["m", "live_private_x", "t"]);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.invoice.total_amount, 200);
  assert.deepEqual(body.invoice.channels, ["wave-ci"]);
  assert.equal(body.custom_data.order_id, ORDER);
  assert.equal(body.actions.callback_url, input.callbackUrl);
  // « ?token= » ajouté par PayDunya : nos paramètres restent lisibles.
  const back = new URL(`${body.actions.return_url}?token=abc`).searchParams;
  assert.equal(back.get("orderId"), "o");
  assert.equal(back.get("text"), "#10160f");
});

test("un refus arrive en HTTP 200 : seul response_code 00 vaut succès", async () => {
  const no = { response_code: "4000", response_text: "MASTER_KEY missing." };
  assert.deepEqual(await createPaydunyaCharge(creds, input, fake(no).f), { ok: false, error: "MASTER_KEY missing." });
  assert.equal((await getPaydunyaStatus(creds, "abc", fake(no).f)).ok, false);
  // Succès sans lien : inutilisable.
  assert.equal((await createPaydunyaCharge(creds, input, fake({ response_code: "00", token: "abc" }).f)).ok, false);
});

test("statut relu chez PayDunya ; une facture de test ne vaut pas paiement", async () => {
  const paid = { response_code: "00", status: "completed", mode: "live", invoice: { total_amount: "200" }, custom_data: { order_id: ORDER } };
  assert.deepEqual(await getPaydunyaStatus(creds, "abc", fake(paid).f), { ok: true, status: "completed", amount: 200, orderId: ORDER });
  const t = await getPaydunyaStatus(creds, "abc", fake({ ...paid, mode: "test" }).f);
  assert.equal(t.ok && t.status, "failed");
  const cancelled = await getPaydunyaStatus(creds, "abc", fake({ ...paid, status: "cancelled", fail_reason: "Annulé" }).f);
  assert.ok(cancelled.ok);
  assert.deepEqual([cancelled.status, cancelled.failureReason], ["failed", "Annulé"]);
});

test("solde PayDunya : par pays, zéros masqués, refus et réponse illisible jamais montrés comme 0", async () => {
  const { f, calls } = fake({ success: true, description: "approximation", "Balance SN": "0.00 XOF", "Balance CI": "202.50 XOF" });
  assert.deepEqual(await getPaydunyaBalances(creds, f), { ok: true, balances: [{ currency: "XOF", amount: 202.5, label: "Côte d’Ivoire" }] });
  assert.equal(calls[0].url, "https://app.paydunya.com/api/v2/disburse/check-balance");
  assert.deepEqual(await getPaydunyaBalances(creds, fake({ success: true, "Balance CI": "0.00 XOF" }).f), { ok: true, balances: [{ currency: "XOF", amount: 0 }] });
  assert.deepEqual(await getPaydunyaBalances(creds, fake({ success: false, message: "User not found" }).f), { ok: false, error: "User not found" });
  assert.equal((await getPaydunyaBalances(creds, fake({ success: true }).f)).ok, false);
});
