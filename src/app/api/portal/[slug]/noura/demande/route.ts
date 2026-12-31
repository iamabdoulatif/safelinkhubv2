// « Demander au responsable » : POST dépose la demande du client, GET dit où elle
// en est. Le ticket rendu n'est jamais dans la réponse : ../telephone le remet au
// téléphone que la borne reconnaît.
import { corsJson } from "@/lib/portal/cors";
import { creerDemande, suivreDemande } from "@/lib/portal/demande-ticket";
import { normalizeMac } from "@/lib/portal/fulfill";
import { contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { codeDansMessage } from "@/lib/portal/carnet-appareils";
import { estUnTicket } from "@/lib/portal/ticket-bloque";
import { phraseContacts } from "@/lib/portal/ticket-perdu";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  return corsJson({ statut: UUID.test(id) ? await suivreDemande(id) : null });
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const texte = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const message = texte(body?.message, 300);
  if (message.length < 5) return corsJson({ error: "Dites en une phrase quel ticket vous aviez, et quand vous l'avez acheté." }, { status: 400 });

  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne) return corsJson({ error: "Noura n'est pas activée sur ce Wi-Fi." }, { status: 404 });
  const contact = phraseContacts(contactsDuRouteur(ligne.router));
  const mac = normalizeMac(String(body?.mac ?? ""));
  if (!mac) return corsJson({ error: `Je ne reconnais pas ce téléphone sur ce Wi-Fi. Rouvrez le portail, puis touchez mon visage. ${contact}` }, { status: 400 });

  const code = texte(body?.code, 32);
  const r = await creerDemande(ligne.router, {
    mac,
    message,
    // Beaucoup écrivent leur code dans la phrase plutôt que dans la case.
    code: estUnTicket(code) ? code : await codeDansMessage(ligne.router.id, message),
    phone: texte(body?.phone, 24).replace(/[^\d+ ]/g, "") || null,
  });
  if ("error" in r) return corsJson({ error: `${r.error} ${contact}` }, { status: 429 });
  return corsJson({
    id: r.id,
    texte: `Votre demande est partie au responsable. Gardez cette page ouverte : je vous donne le ticket dès qu'il répond. Si vous la fermez, revenez ici et touchez « J'ai perdu mon ticket », puis « Chercher avec ce téléphone ». ${contact}`,
  });
}
