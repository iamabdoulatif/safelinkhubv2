import assert from "node:assert/strict";
import { test } from "node:test";
import { masquer, resumerJournal } from "./router-observe";

test("rien de ce qui identifie un client ou ouvre un accès ne sort", () => {
  assert.equal(masquer("4jfocqkq (10.0.3.2): login failed"), "…qkq (10.0.3.2): login failed");
  assert.equal(masquer("AA:BB:CC:DD:EE:3F (10.0.3.2): trying to log in by mac"), "MAC…3F (10.0.3.2): trying to log in by mac");
  assert.equal(masquer("+2250701020304 et 0701020304"), "numéro masqué et numéro masqué");
  assert.equal(masquer("de 41.207.1.9 par 10.66.0.12 vers 10.0.0.1 et 8.8.8.8"), "de IP publique par IP du tunnel vers 10.0.0.1 et 8.8.8.8");
  assert.equal(masquer("client@exemple.ci"), "e-mail masqué");
  assert.equal(masquer('name=x password="a b" pre-shared-key=abc= fin'), "name=x password=masqué pre-shared-key=masqué fin");
  assert.equal(masquer("login failure for user safelinkhub-api from"), "login failure for user safelinkhub-api from");
  assert.equal(masquer("RouterOS 7.23.3 depuis 3w2d"), "RouterOS 7.23.3 depuis 3w2d");
});

test("journal : la commande recopiée par RouterOS est retirée, les répétitions groupées", () => {
  const ligne = (time: string, message: string) => ({ time, topics: "system,info", message });
  assert.deepEqual(
    resumerJournal([
      ligne("12:00", "user added by api:admin@:: (*1 = /ip hotspot user add name=4jfocqkq password=4jfocqkq)"),
      ligne("12:01", "ether2 link down"),
      ligne("12:02", "ether2 link down"),
    ]),
    ["12:00 [system,info] user added by api:admin@::", "12:02 [system,info] ether2 link down ×2"],
  );
});
