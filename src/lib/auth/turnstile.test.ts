import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { passesTurnstile, turnstileSiteKey } from "./turnstile";

const env = process.env as Record<string, string | undefined>;
const realFetch = globalThis.fetch;
let calls = 0;

function cloudflareRepond(json: unknown) {
  calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return Response.json(json);
  }) as typeof fetch;
}
function formulaire(token?: string) {
  const fd = new FormData();
  if (token !== undefined) fd.set("cf-turnstile-response", token);
  return fd;
}

beforeEach(() => {
  env.NODE_ENV = "production";
  env.NEXT_PUBLIC_APP_URL = "https://safelinkhub.io";
  env.TURNSTILE_SITE_KEY = "site";
  env.TURNSTILE_SECRET_KEY = "secret";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete env.TURNSTILE_SITE_KEY;
  delete env.TURNSTILE_SECRET_KEY;
});

const OK = { success: true, action: "login", hostname: "safelinkhub.io" };

it("sans les deux clés : contrôle inactif, personne n'est bloqué", async () => {
  delete env.TURNSTILE_SECRET_KEY;
  cloudflareRepond({ success: false });
  assert.equal(turnstileSiteKey(), null);
  assert.equal(await passesTurnstile(formulaire(), "login", "1.2.3.4"), true);
  assert.equal(calls, 0);
});

it("jeton valide : accepté", async () => {
  cloudflareRepond(OK);
  assert.equal(await passesTurnstile(formulaire("jeton"), "login", "1.2.3.4"), true);
});

it("jeton absent : refusé sans appeler Cloudflare", async () => {
  cloudflareRepond(OK);
  assert.equal(await passesTurnstile(formulaire(), "login", "1.2.3.4"), false);
  assert.equal(calls, 0);
});

it("refus de Cloudflare, autre formulaire, autre site ou panne : refusé", async () => {
  for (const r of [{ success: false }, { ...OK, action: "signup" }, { ...OK, hostname: "pirate.example" }, { ...OK, hostname: "xsafelinkhub.io" }]) {
    cloudflareRepond(r);
    assert.equal(await passesTurnstile(formulaire("jeton"), "login", "1.2.3.4"), false);
  }
  globalThis.fetch = (async () => { throw new Error("panne"); }) as typeof fetch;
  assert.equal(await passesTurnstile(formulaire("jeton"), "login", "1.2.3.4"), false);
});
