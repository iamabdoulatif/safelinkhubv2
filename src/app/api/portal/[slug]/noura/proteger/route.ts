// « Protéger mon ticket » : POST avec « code » lie un ticket à un numéro et à un
// code secret ; sans « code », le rend à qui présente les deux. « sms » demande un
// code par SMS quand le code secret est oublié, « codeSms » le présente.
import { corsJson } from "@/lib/portal/cors";
import { normalizeMac } from "@/lib/portal/fulfill";
import { contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { getOrgDial } from "@/lib/portal/org-dial";
import { sanitizeClientDial, toInternational } from "@/lib/portal/otp";
import { estUnTicket } from "@/lib/portal/ticket-bloque";
import { phraseContacts } from "@/lib/portal/ticket-perdu";
import { envoyerCodeSms, protegerTicket, retrouverTicketProtege, type Reponse } from "@/lib/portal/ticket-protege";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  const limite = await enforcePublicSubmissionRateLimit("portal_ticket");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de vérifications en ce moment. Réessayez dans une heure." }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne) return corsJson({ error: "Noura n'est pas activée sur ce Wi-Fi." }, { status: 404 });

  const mac = normalizeMac(String(body?.mac ?? ""));
  if (!mac) return corsJson({ error: "Je ne reconnais pas ce téléphone sur ce Wi-Fi. Reconnectez-vous au Wi-Fi, rouvrez le portail, puis touchez mon visage." }, { status: 400 });
  const { dialCode } = await getOrgDial(ligne.router.orgId);
  const phone = toInternational(String(body?.phone ?? ""), sanitizeClientDial(body?.dialCode, dialCode));
  if (phone.length < 10 || phone.length > 15) return corsJson({ error: "Ce numéro n'est pas complet. Vérifiez-le, et le pays aussi." }, { status: 400 });

  const chiffres = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  let r: Reponse;
  if (body?.code !== undefined) {
    const code = String(body.code).trim();
    if (!estUnTicket(code)) return corsJson({ error: "Ce code n'a pas la bonne forme. Recopiez-le tel qu'il est écrit." }, { status: 400 });
    r = await protegerTicket(ligne.router, { mac, code, phone, secret: chiffres(body.secret) });
  } else if (body?.sms === true) {
    r = await envoyerCodeSms(ligne.router, phone);
  } else {
    r = await retrouverTicketProtege(ligne.router, { mac, phone, ...(body?.codeSms !== undefined ? { codeSms: chiffres(body.codeSms) } : { secret: chiffres(body?.secret) }) });
  }
  return corsJson({ ...r, texte: r.texte + (r.demande ? ` ${phraseContacts(contactsDuRouteur(ligne.router))}` : "") });
}
