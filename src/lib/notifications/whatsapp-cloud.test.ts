import assert from "node:assert/strict";
import { test } from "node:test";
import { sendWhatsappCloud } from "./whatsapp-broadcast";

// Ticket Wi-Fi : un paramètre {{n}} du modèle Meta par case, id du message renvoyé.
test("sendWhatsappCloud : modèle à plusieurs paramètres + messageId", async () => {
  process.env.KAPSO_API_KEY = "k";
  process.env.WHATSAPP_PHONE_ID = "123";
  const realFetch = globalThis.fetch;
  let url = "";
  let headers: Record<string, string> = {};
  let sent: { template?: { name: string; components: { parameters: { text: string }[] }[] } } = {};
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    url = u;
    headers = init.headers as Record<string, string>;
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await sendWhatsappCloud("2250700000000", ["Jour", "ABC123"], { template: "slh_ticket_wifi" });
    assert.deepEqual(r, { ok: true, configured: true, messageId: "wamid.X" });
    assert.equal(url, "https://api.kapso.ai/meta/whatsapp/v24.0/123/messages");
    assert.equal(headers["X-API-Key"], "k");
    assert.equal(sent.template?.name, "slh_ticket_wifi");
    assert.deepEqual(sent.template?.components[0].parameters.map((p) => p.text), ["Jour", "ABC123"]);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KAPSO_API_KEY;
    delete process.env.WHATSAPP_PHONE_ID;
  }
});
