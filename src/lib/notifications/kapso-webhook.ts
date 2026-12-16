// Signature des webhooks Kapso (WhatsApp) : HMAC-SHA256 du corps BRUT, en hex,
// dans l'en-tête X-Webhook-Signature. Le secret est celui déclaré à la création
// du webhook chez Kapso (KAPSO_WEBHOOK_SECRET).
import { createHmac, timingSafeEqual } from "node:crypto";

export function isKapsoSignatureValid(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
  const got = Buffer.from(signature.trim().toLowerCase());
  return got.length === expected.length && timingSafeEqual(got, expected);
}
