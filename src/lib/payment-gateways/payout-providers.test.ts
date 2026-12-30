import assert from "node:assert/strict";
import { test } from "node:test";
import { findPayoutDestination, normalizePayoutPhone, PAYOUT_CATALOG } from "./payout-catalog";
import {
  findLostPayout,
  mapPawapayStatus,
  mapPaystackStatus,
  mapSaspayStatus,
  pickPaystackBank,
  sendPayout,
  sumBalances,
  nonZeroBalances,
  readBalances,
  readPayout,
  saspayShortfall,
  type PayoutTarget,
} from "./payout-providers";

const country = (p: keyof typeof PAYOUT_CATALOG, iso2: string) => PAYOUT_CATALOG[p].find((c) => c.iso2 === iso2)!;

test("numéros : local, +indicatif, 00indicatif ; 0 initial gardé en CI/BJ, retiré ailleurs", () => {
  const ci = country("pawapay", "CI");
  assert.equal(normalizePayoutPhone("07 00 00 00 00", ci), "+2250700000000");
  assert.equal(normalizePayoutPhone("+225 05 01 02 03 04", ci), "+2250501020304");
  assert.equal(normalizePayoutPhone("00225 0102030405", ci), "+2250102030405");
  assert.equal(normalizePayoutPhone("0700", ci), null);
  const sn = country("pawapay", "SN");
  assert.equal(normalizePayoutPhone("77 000 00 00", sn), "+221770000000");
  assert.equal(normalizePayoutPhone("+221 77 000 00 00", sn), "+221770000000");
  const gh = country("paystack", "GH");
  assert.equal(normalizePayoutPhone("055 123 4987", gh), "+233551234987");
});

test("catalogue : chaque pays a une devise et des codes uniques par fournisseur", () => {
  for (const [provider, countries] of Object.entries(PAYOUT_CATALOG)) {
    for (const c of countries) {
      assert.match(c.currency, /^[A-Z]{3}$/, `${provider} ${c.iso2}`);
      assert.equal(new Set(c.methods.map((m) => m.id)).size, c.methods.length, `${provider} ${c.iso2}`);
    }
  }
  assert.equal(findPayoutDestination("genius_pay", "CI", "djamo")?.method.kind, "card");
  assert.equal(findPayoutDestination("paystack", "CI", "wave"), null); // Paystack ne vire pas en XOF
});

test("statuts fournisseurs → statuts normalisés", () => {
  assert.equal(mapPawapayStatus("COMPLETED"), "succeeded");
  assert.equal(mapPawapayStatus("ENQUEUED"), "processing");
  assert.equal(mapSaspayStatus("SUCCESS"), "succeeded");
  assert.equal(mapSaspayStatus("CANCELLED"), "cancelled");
  assert.equal(mapPaystackStatus("success").status, "succeeded");
  assert.equal(mapPaystackStatus("otp").status, "processing");
  assert.match(mapPaystackStatus("otp").reason ?? "", /OTP/);
});

test("soldes additionnés par devise ; Paystack en sous-unités", () => {
  assert.deepEqual(
    sumBalances([{ currency: "XOF", balance: "1000" }, { currency: "XOF", balance: "500.5" }, { currency: "XAF", balance: "20" }], "balance"),
    [{ currency: "XOF", amount: 1500.5 }, { currency: "XAF", amount: 20 }],
  );
  assert.deepEqual(sumBalances([{ currency: "GHS", balance: 12345 }], "balance", 100), [{ currency: "GHS", amount: 123.45 }]);
});

test("Paystack : opérateur trouvé par nom, jamais deviné", () => {
  const banks = [{ name: "MTN Mobile Money", code: "MTN" }, { name: "Telecel Ghana (Vodafone)", code: "VOD" }];
  assert.equal(pickPaystackBank(banks, "vodafone|telecel"), "VOD");
  assert.equal(pickPaystackBank(banks, "airteltigo|airtel tigo"), null);
});

const target = (provider: keyof typeof PAYOUT_CATALOG, iso2: string, methodId: string, phone: string): PayoutTarget => {
  const d = findPayoutDestination(provider, iso2, methodId)!;
  return { reference: "3f0c1a7e-0000-4000-8000-000000000001", amount: 5000, country: d.country, method: d.method, phone, name: "Awa Koné" };
};

test("PawaPay : corps v2 (payoutId = référence, MMO, montant chaîne) ; 500 = ambigu", async () => {
  let body: Record<string, unknown> = {};
  let url = "";
  const ok = (async (u: string, init: RequestInit) => {
    url = u;
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ payoutId: body.payoutId, status: "ACCEPTED" }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await sendPayout("pawapay", "tok", target("pawapay", "SN", "wave", "+221770000000"), ok);
  assert.equal(url, "https://api.pawapay.io/v2/payouts");
  assert.deepEqual(body.recipient, { type: "MMO", accountDetails: { phoneNumber: "221770000000", provider: "WAVE_SEN" } });
  assert.equal(body.amount, "5000");
  assert.equal(body.currency, "XOF");
  assert.deepEqual(r, { ok: true, payout: { id: "3f0c1a7e-0000-4000-8000-000000000001", status: "processing", fee: null, failureReason: null } });

  const rejected = (async () =>
    new Response(JSON.stringify({ status: "REJECTED", failureReason: { failureCode: "INVALID_PHONE_NUMBER", failureMessage: "bad phone" } }), { status: 400 })) as unknown as typeof fetch;
  assert.deepEqual(await sendPayout("pawapay", "tok", target("pawapay", "CI", "orange_money", "+2250700000000"), rejected), {
    ok: false,
    error: "bad phone",
    ambiguous: false,
  });

  let calls = 0;
  const down = (async () => {
    calls++;
    return new Response(JSON.stringify({ failureReason: { failureCode: "UNKNOWN_ERROR" } }), { status: 500 });
  }) as unknown as typeof fetch;
  const r3 = await sendPayout("pawapay", "tok", target("pawapay", "CI", "orange_money", "+2250700000000"), down);
  assert.equal((r3 as { ambiguous: boolean }).ambiguous, true);
  assert.equal(calls, 3); // payoutId idempotent : rejouable
});

test("SasPay : méthode = code réseau, msisdn sans +, Idempotency-Key = référence", async () => {
  let body: Record<string, unknown> = {};
  let headers: Record<string, string> = {};
  const f = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    headers = init.headers as Record<string, string>;
    return new Response(JSON.stringify({ message: "ok", id: "sp-1" }), { status: 201 });
  }) as unknown as typeof fetch;
  const r = await sendPayout("saspay", "sk_live_x", target("saspay", "ML", "orange_money", "+22370000000"), f);
  assert.equal(body.method, "orange_ml");
  assert.equal(body.country, "ML");
  assert.deepEqual(body.recipient, { msisdn: "22370000000" });
  assert.equal(headers["Idempotency-Key"], "3f0c1a7e-0000-4000-8000-000000000001");
  assert.deepEqual(r, { ok: true, payout: { id: "sp-1", status: "processing", fee: null, failureReason: null } });
});

test("Paystack : opérateur lu via /bank, destinataire puis virement en sous-unités", async () => {
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  const f = (async (u: string, init: RequestInit) => {
    calls.push({ url: u, body: init.body ? JSON.parse(String(init.body)) : null });
    if (u.includes("/bank?")) return new Response(JSON.stringify({ data: [{ name: "MTN Mobile Money", code: "MTN" }] }), { status: 200 });
    if (u.endsWith("/transferrecipient")) return new Response(JSON.stringify({ data: { recipient_code: "RCP_1" } }), { status: 201 });
    return new Response(JSON.stringify({ data: { transfer_code: "TRF_1", status: "pending" } }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await sendPayout("paystack", "sk_live_x", target("paystack", "GH", "mtn_money", "+233551234987"), f);
  assert.equal(calls[0].url, "https://api.paystack.co/bank?currency=GHS&type=mobile_money");
  assert.deepEqual(calls[1].body, { type: "mobile_money", name: "Awa Koné", account_number: "0551234987", bank_code: "MTN", currency: "GHS" });
  assert.equal(calls[2].body?.amount, 500000);
  assert.equal(calls[2].body?.recipient, "RCP_1");
  assert.deepEqual(r, { ok: true, payout: { id: "TRF_1", status: "processing", fee: null, failureReason: null } });
});

test("recharge portefeuille : numéro SafeLinkHub lu dans l'env, XOF seulement", async () => {
  const { parseTopupTarget, topupProvidersFor } = await import("./payout-catalog");
  const t = parseTopupTarget(" CI:wave:+2250700000000 ");
  assert.deepEqual(t, { iso2: "CI", methodId: "wave", phone: "+2250700000000" });
  assert.equal(parseTopupTarget(""), null);
  assert.equal(parseTopupTarget("CI:wave:07 00"), null, "format strict : rien de deviné");
  assert.deepEqual(topupProvidersFor(t, ["genius_pay", "paystack", "pawapay"]), ["genius_pay", "pawapay"], "Paystack ne verse pas en XOF");
  assert.deepEqual(topupProvidersFor(null, ["genius_pay"]), []);
});

test("SasPay : solde lu dans available_amount, une page de 100, devises vides masquées", async () => {
  let url = "";
  const wallet = (country: string, currency: string, available: string, pending = "0.00") => ({ country, currency, available_amount: available, pending_amount: pending });
  const f = (async (u: string) => {
    url = u;
    return new Response(
      JSON.stringify({ success: true, data: { count: 3, next: null, results: [wallet("ZM", "ZMW", "0.00"), wallet("CI", "XOF", "500.00"), wallet("SN", "XOF", "0.00"), wallet("GN", "GNF", "0.00", "7000.00")] } }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  const r = await readBalances("saspay", "sk_live_x", f);
  assert.match(url, /\/merchant-balances\/\?page_size=100$/);
  assert.deepEqual(r, { ok: true, balances: [{ currency: "XOF", amount: 500 }, { currency: "GNF", amount: 0, pending: 7000 }] }, "un montant en attente se voit même à 0 disponible");
  assert.deepEqual(nonZeroBalances([{ currency: "USD", amount: 0 }, { currency: "XOF", amount: 0 }]), [{ currency: "XOF", amount: 0 }]);
});

test("FeexPay : retrait Bénin (réseau partagé), refus net, coupure, solde par opérateur", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const reply = (status: number, body: unknown) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
  const bj = country("feexpay", "BJ");
  const t: PayoutTarget = {
    reference: "0b0e7a52-8d0a-4c56-9d3e-111111111111",
    amount: 5000,
    country: bj,
    method: bj.methods.find((m) => m.id === "moov_money")!,
    phone: "+2290100000000",
    name: "Awa",
  };
  const sent = await sendPayout("feexpay", "shop1:fp_x", t, reply(200, { reference: "po-1", status: "PENDING" }));
  assert.ok(sent.ok && sent.payout.id === "po-1" && sent.payout.status === "processing");
  assert.ok(calls[0].url.endsWith("/payouts/public/transfer/global"));
  const h = new Headers(calls[0].init.headers);
  assert.equal(h.get("authorization"), "Bearer fp_x");
  assert.equal(h.get("idempotency-key"), t.reference);
  const body = JSON.parse(String(calls[0].init.body));
  assert.deepEqual([body.shop, body.network, body.phoneNumber, body.amount], ["shop1", "MOOV", "2290100000000", 5000]);

  const refused = await sendPayout("feexpay", "shop1:fp_x", t, reply(400, { message: "Low balance" }));
  assert.ok(!refused.ok && !refused.ambiguous && /un solde par opérateur/.test(refused.error));
  // Conflit d'idempotence : le retrait est peut-être parti, jamais « échoué ».
  const unsure = await sendPayout("feexpay", "shop1:fp_x", t, reply(409, { code: "IDEMPOTENCY_IN_PROGRESS" }));
  assert.ok(!unsure.ok && unsure.ambiguous);

  const bal = { success: true, data: { success: true, data: { balances: { "WAVE CI": 1200, "MTN CG": 30, MOOV: 0 } } } };
  assert.deepEqual(await readBalances("feexpay", "shop1:fp_x", reply(200, bal)), {
    ok: true,
    balances: [
      { label: "WAVE CI", amount: 1200, currency: "XOF" },
      { label: "MTN CG", amount: 30, currency: "XAF" },
    ],
  });
});

test("SasPay / FeexPay : un refus après une coupure reste ambigu", async () => {
  for (const [provider, key] of [["saspay", "sk_live_x"], ["feexpay", "shop:key"]] as const) {
    const dest = findPayoutDestination(provider, "CI", "mtn_money") ?? findPayoutDestination(provider, "BJ", "mtn_money")!;
    let n = 0;
    const f = (async () => {
      if (n++ === 0) throw new Error("coupure");
      return new Response(JSON.stringify({ message: "duplicate", code: "X" }), { status: 409 });
    }) as unknown as typeof fetch;
    const r = await sendPayout(provider, key, { reference: "r", amount: 500, country: dest.country, method: dest.method, phone: `+${dest.country.dial}0700000000` }, f);
    assert.ok(!r.ok && r.ambiguous, provider);
  }
});

/** Faux SasPay : une réponse JSON par morceau d'URL. */
const saspayApi = (routes: Record<string, unknown>) =>
  (async (u: string) => {
    const hit = Object.entries(routes).find(([k]) => String(u).includes(k));
    return new Response(JSON.stringify(hit ? { success: true, data: hit[1] } : { success: false }), { status: hit ? 200 : 503 });
  }) as unknown as typeof fetch;

test("SasPay : référence visible dans la description, frais en plus du montant", async () => {
  let body: Record<string, unknown> = {};
  const f = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ id: "sp-1" }), { status: 201 });
  }) as unknown as typeof fetch;
  const t = target("saspay", "CI", "wave", "+2250700000000");
  await sendPayout("saspay", "sk_live_x", t, f);
  assert.ok(String(body.description).includes(t.reference));
  assert.equal(body.fee_charge_mode, "ADD_ON");
});

test("SasPay : retrait perdu retrouvé par la référence de sa description, sinon null", async () => {
  const f = saspayApi({
    "/transactions/": { next: null, results: [
      { id: "a", description: "Retrait SafeLinkHub autre", status: "SUCCESS" },
      { id: "b", description: "Retrait SafeLinkHub ref-1", status: "SUCCESS", client_fee: "9.00", fee_charge_mode: "ADD_ON" },
    ] },
  });
  assert.deepEqual(await findLostPayout("saspay", "sk_live_x", "ref-1", f), { id: "b", status: "succeeded", fee: 9, failureReason: null });
  assert.equal(await findLostPayout("saspay", "sk_live_x", "ref-2", f), null);
  assert.equal(await findLostPayout("saspay", "sk_live_x", "ref-1", saspayApi({})), null);
});

test("SasPay : réglage « frais déduits » du compte signalé, pas ignoré en silence", async () => {
  const read = (extra: object) => readPayout("saspay", "sk_live_x", "b", saspayApi({ "/verify/": { id: "b", ...extra } }));
  const deducted = await read({ status: "SUCCESS", fee_charge_mode: "DEDUCTED", client_fee: "9.00" });
  assert.ok(deducted.ok && deducted.payout.status === "succeeded" && /déduits/.test(deducted.payout.failureReason ?? ""));
  const failed = await read({ status: "FAILED", fee_charge_mode: "DEDUCTED" });
  assert.ok(failed.ok && failed.payout.failureReason === null);
});

test("SasPay : solde du wallet du pays, frais compris ; illisible = on laisse passer", async () => {
  const wallet = (country: string, available_amount: string, is_frozen = false) => ({ country, currency: "XOF", available_amount, is_frozen });
  const rates = [{ country_code: "CI", network_code: "wave_ci", payout: { available: true, tiers: [
    { min_amount: "0.00", max_amount: "500000.00", percent: "1.800", fixed: "0.00", floor_amount: null, cap_amount: "5000.00" },
  ] } }];
  const ask = (amount: number, results: unknown[], extra: Record<string, unknown> = { "/my-rates/": rates }) =>
    saspayShortfall("sk_live_x", { ...target("saspay", "CI", "wave", "+2250700000000"), amount }, saspayApi({ "/merchant-balances/": { results }, ...extra }));

  assert.equal(await ask(1000, [wallet("CI", "1018.00")]), null); // 1000 + 1,8 % tout juste
  assert.match((await ask(1000, [wallet("CI", "1017.00")])) ?? "", /Côte d'Ivoire.*1.018/);
  assert.match((await ask(1000, [wallet("SN", "90000.00")])) ?? "", /insuffisant/); // même devise, autre pays
  assert.match((await ask(1000, [wallet("CI", "90000.00", true)])) ?? "", /gelé/);
  assert.equal(await ask(1000, [wallet("CI", "1000.00")], {}), null); // tarif illisible : frais inconnus
  assert.equal(await ask(1000, [wallet("6d1a3f2e-8b4c", "0")]), null); // pays non reconnu
  assert.equal(await saspayShortfall("sk_live_x", target("saspay", "CI", "wave", "+2250700000000"), saspayApi({})), null);
});
