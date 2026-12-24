import test from "node:test";
import assert from "node:assert/strict";
import {
  walledGardenHosts,
  walledGardenScriptLines,
  wildcardDomains,
  addressListDnsEntries,
} from "./walled-garden";

test("les jokers sont posés tels quels : « .*\\.x » est accepté par RouterOS mais ne laisse passer personne", () => {
  const hosts = walledGardenHosts("safelinkhub.io");
  assert.ok(hosts.includes("safelinkhub.io") && hosts.includes("*.safelinkhub.io") && hosts.includes("*.genius.ci"));
  assert.deepEqual(hosts.filter((h) => h.includes("\\")), []);
  const script = walledGardenScriptLines("safelinkhub.io");
  assert.ok(script.includes('/ip hotspot walled-garden add dst-host="*.genius.ci" action=allow'));
  // Un joker n'est pas résolvable : jamais dans la table par adresse.
  assert.ok(!script.includes('walled-garden ip add dst-host="*.'));
});

test("wildcardDomains : un domaine par joker du catalogue, jamais l'app", () => {
  const domains = wildcardDomains();
  assert.ok(domains.includes("wave.com"));
  assert.ok(domains.includes("genius.ci"));
  assert.ok(!domains.some((d) => d.includes("*")));
  assert.ok(!domains.includes("safelinkhub.io"));
  assert.ok(!wildcardDomains(["*.wave.com"]).includes("wave.com"));
});

test("walledGardenScriptLines : FWD match-subdomain + liste d'adresses, protégés", () => {
  const script = walledGardenScriptLines("safelinkhub.io");
  assert.match(
    script,
    /:do \{ \/ip dns static add name="wave\.com" type=FWD forward-to=1\.1\.1\.1 match-subdomain=yes address-list="safelinkhub-walled-garden" comment="safelinkhub-walled-garden" \} on-error=/,
  );
  assert.match(script, /walled-garden ip add dst-address-list="safelinkhub-walled-garden" action=accept protocol=udp dst-port=443/);
  assert.match(script, /\/ip dns static remove \[find comment="safelinkhub-walled-garden"\]/);
});

test("addressListDnsEntries : hôtes concrets non couverts inclus, sans doublon de joker", () => {
  const entries = addressListDnsEntries();
  const byName = new Map(entries.map((e) => [e.name, e.matchSubdomain]));
  assert.equal(byName.get("cdn.tailwindcss.com"), false);
  assert.equal(byName.get("fonts.googleapis.com"), false);
  assert.equal(byName.get("wave.com"), true);
  // checkout.paystack.com est couvert par le joker paystack.com
  assert.ok(!byName.has("checkout.paystack.com"));
  assert.equal(entries.length, byName.size);
});
