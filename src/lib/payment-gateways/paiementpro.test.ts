import assert from "node:assert/strict";
import { test } from "node:test";
import {
  paiementProChannel,
  paiementProSession,
  pushPaiementPro,
  watchPaiementPro,
  usesProcessingShortcut,
  resolveOrangeDestination,
} from "./paiementpro";

function fakeFetch(hops: string[]): typeof fetch {
  return (async (input: string | URL | Request) => {
    const idx = hops.indexOf(String(input));
    const loc = idx >= 0 ? hops[idx + 1] : undefined;
    return {
      status: loc ? 302 : 200,
      headers: { get: (h: string) => (h.toLowerCase() === "location" ? (loc ?? null) : null) },
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

test("paiementProChannel : canaux CI, rien ailleurs", () => {
  assert.equal(paiementProChannel("orange_money", "CI"), "OMCIV2");
  assert.equal(paiementProChannel("mtn_money", "CI"), "MOMOCI");
  assert.equal(paiementProChannel("moov_money", "CI"), "FLOOZ");
  assert.equal(paiementProChannel("wave", "CI"), null);
  assert.equal(paiementProChannel("orange_money", "SN"), null);
});

test("paiementProSession : sessionid des seules URL paiementpro.net", () => {
  assert.equal(
    paiementProSession("https://www.paiementpro.net/webservice/onlinepayment/processing_v2.php?sessionid=abc"),
    "abc",
  );
  assert.equal(paiementProSession("https://evil.example/?sessionid=abc"), null);
});

test("usesProcessingShortcut : Orange seulement (MTN/Moov cassent in-page)", () => {
  assert.equal(usesProcessingShortcut("orange_money"), true);
  assert.equal(usesProcessingShortcut("mtn_money"), false);
  assert.equal(usesProcessingShortcut("moov_money"), false);
});

test("resolveOrangeDestination : suit la redirection jusqu'à Orange, hors paiementpro.net", async () => {
  const hops = [
    "https://www.paiementpro.net/webservice/onlinepayment/processing_v2.php?sessionid=abc",
    "https://www.paiementpro.net/webservice/onlinepayment/redirect.php?x=1",
    "https://webpayment.orange-money.com/pay/abc",
  ];
  assert.equal(await resolveOrangeDestination(hops[0], fakeFetch(hops)), hops[2]);
});

test("resolveOrangeDestination : garde processing_v2 si pas de sortie de paiementpro.net", async () => {
  const url = "https://www.paiementpro.net/webservice/onlinepayment/processing_v2.php?sessionid=z";
  assert.equal(await resolveOrangeDestination(url, fakeFetch([url])), url);
});

const PP_URL = "https://www.paiementpro.net/webservice/onlinepayment/processing_v2.php?sessionid=s1";

/** Faux PaiementPro : une réponse par script appelé ; note les appels. */
function fakePP(replies: Record<string, string | (() => string)>) {
  const calls: { path: string; body: string }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).split("/").pop()!;
    calls.push({ path, body: String(init?.body ?? "") });
    const r = replies[path] ?? "";
    return new Response(typeof r === "function" ? r() : r);
  }) as typeof fetch;
  return { impl, calls };
}

test("pushPaiementPro : MTN envoyé au numéro du client, sans formulaire", async () => {
  const { impl, calls } = fakePP({ "setTranChannel.php": "0", "init_mtnci-payment_v2.php": "1000|ok|u-1" });
  const r = await pushPaiementPro({ paymentUrl: PP_URL, method: "mtn_money", reference: "MTX-1", amountFcfa: 200, phone: "+225 05 00 00 00 00" }, impl);
  assert.deepEqual(r, { ok: true, reference: "MTX-1", session: "s1", uuid: "u-1", phone: "2250500000000" });
  assert.match(calls[0].body, /channel=MOMOCI/);
  assert.match(calls[1].body, /MSISDN=2250500000000/);
});

test("pushPaiementPro : refus net → repli permis ; réponse ambiguë → jamais deux débits", async () => {
  const input = { paymentUrl: PP_URL, method: "moov_money" as const, reference: "MTX-2", amountFcfa: 200, phone: "2250700000000" };
  const no = await pushPaiementPro(input, fakePP({ "setTranChannel.php": "0", "init_moov-payment_v2.php": '-1|Erreur {"message":"MSISDN verification failed."}' }).impl);
  assert.equal(no.ok, false);
  assert.ok(!no.ok && !no.maybeSent && no.badNumber && /Moov Money/.test(no.error));
  const odd = await pushPaiementPro(input, fakePP({ "setTranChannel.php": "0", "init_moov-payment_v2.php": "<html>504</html>" }).impl);
  assert.ok(!odd.ok && odd.maybeSent);
});

test("watchPaiementPro : attend, confirme, puis revient chez GeniusPay seulement", async () => {
  const push = { ok: true as const, reference: "MTX-1", session: "s1", uuid: "u-1", phone: "2250500000000" };
  const run = (codes: string[], back: string) => {
    const f = fakePP({ "checkapproved_mtnci_v2.php": () => codes.shift() ?? "-1|", "getReturnUrl_v2.php": back });
    return watchPaiementPro(push, { method: "mtn_money", amountFcfa: 200 }, { fetchImpl: f.impl, everyMs: 0, tries: 4 }).then((ok) => ({ ok, paths: f.calls.map((c) => c.path) }));
  };
  const good = await run(["-1|attente", "0|ok"], "https://geniuspay.ci/retour");
  assert.ok(good.ok && good.paths.includes("retour"));
  const evil = await run(["0|ok"], "https://evil.example/retour");
  assert.ok(!evil.paths.includes("retour"));
  assert.equal((await run(["-2|solde insuffisant"], "")).ok, false);
  assert.equal((await run([], "")).ok, false);
});

test("réponse de PaiementPro au journal, sans numéro de téléphone", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  await pushPaiementPro(
    { paymentUrl: PP_URL, method: "mtn_money", reference: "MTX-9", amountFcfa: 200, phone: "2250500000000" },
    fakePP({ "setTranChannel.php": "0", "init_mtnci-payment_v2.php": "-1|refus 2250500000000|" }).impl,
  );
  const line = String(log.mock.calls[0].arguments[0]);
  assert.match(line, /"paiementpro push".*"MTX-9".*-1\|refus #/);
  assert.doesNotMatch(line, /2250500000000/);
});
