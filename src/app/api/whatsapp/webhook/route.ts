// Webhook Kapso (WhatsApp) : messages reçus sur le numéro de la plateforme,
// par exemple les réponses aux rappels. Public : la seule protection est la
// signature HMAC (KAPSO_WEBHOOK_SECRET).
//
// Déclaré chez Kapso : POST https://safelinkhub.io/api/whatsapp/webhook,
// événement whatsapp.message.received. Kapso attend un 200 en moins de 10 s,
// sinon il renvoie (même X-Idempotency-Key).

import { isKapsoSignatureValid } from "@/lib/notifications/kapso-webhook";

type KapsoInbound = {
  message?: { id?: string; from?: string; type?: string; text?: { body?: string } };
  phone_number_id?: string;
};

export async function POST(request: Request) {
  // Corps BRUT : un JSON re-sérialisé casserait la signature.
  const rawBody = await request.text();
  if (!isKapsoSignatureValid(rawBody, request.headers.get("x-webhook-signature"), process.env.KAPSO_WEBHOOK_SECRET)) {
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }
  let payload: KapsoInbound;
  try {
    payload = JSON.parse(rawBody) as KapsoInbound;
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  const event = request.headers.get("x-webhook-event") ?? "";
  if (event === "whatsapp.message.received") {
    const m = payload.message ?? {};
    // ponytail: réponse seulement journalisée (la conversation complète est
    // dans la boîte de réception Kapso) ; la ranger en base le jour où l'app
    // doit y réagir.
    console.info("[kapso] réponse WhatsApp", {
      id: m.id,
      from: m.from ? `…${m.from.slice(-4)}` : null,
      type: m.type,
      text: m.text?.body?.slice(0, 500),
    });
  }
  return Response.json({ ok: true });
}
