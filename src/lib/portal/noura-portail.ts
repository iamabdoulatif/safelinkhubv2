import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, routers, routerSerialLocks } from "@/lib/db/schema";
import { NOURA } from "@/components/support/support-chat-ui";
import { PARLER_IVOIRIEN } from "@/lib/ai/nouchi";
import { phraseContacts, type Contacts } from "./ticket-perdu";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Le routeur dont vient la page, seulement si l'exploitant y a activé Noura.
 * L'id gravé peut être périmé (routeur ré-enrôlé) : repli sur la série.
 */
export async function routeurAvecNoura(slug: string, routerId: string, serial: string) {
  const db = getDb();
  const trouver = async (id: string) => {
    const [ligne] = await db
      .select({ router: routers, zone: organizations.name })
      .from(routers)
      .innerJoin(organizations, eq(organizations.id, routers.orgId))
      .where(and(eq(routers.id, id), eq(organizations.slug, slug)))
      .limit(1);
    return ligne;
  };
  let ligne = UUID.test(routerId) ? await trouver(routerId) : undefined;
  if (!ligne && serial) {
    const [verrou] = await db
      .select({ id: routerSerialLocks.routerId })
      .from(routerSerialLocks)
      .where(and(eq(routerSerialLocks.serialNumber, serial), isNull(routerSerialLocks.releasedAt)))
      .limit(1);
    if (verrou?.id) ligne = await trouver(verrou.id);
  }
  return ligne?.router.portalNoura ? ligne : null;
}

export const contactsDuRouteur = (r: { portalSupportWhatsapp: string | null; portalSupportPhone: string | null }): Contacts => ({
  whatsapp: r.portalSupportWhatsapp ?? undefined,
  telephone: r.portalSupportPhone ?? undefined,
});

/**
 * La bulle posée sur le portail : un simple lien vers la page de Noura. ES5,
 * sans dépendance : elle tourne dans la fenêtre Wi-Fi de vieux téléphones.
 * À gauche : les boutons d'achat des portails sont à droite et au centre.
 * L'adresse MAC passe après « # » : elle n'est ni envoyée ni journalisée.
 */
export function scriptBulle(appUrl: string, slug: string, routerId: string): string {
  const page = `${appUrl}/portal/noura?${new URLSearchParams({ slug, routerId })}`;
  return `(function(){
  if(document.getElementById("slh-noura")) return;
  var mac = (window.SLH_PORTAL && window.SLH_PORTAL.mac) || "";
  var a = document.createElement("a");
  a.id = "slh-noura";
  a.href = ${JSON.stringify(page)} + "#mac=" + encodeURIComponent(mac);
  a.setAttribute("aria-label", "Demander de l'aide à Noura");
  a.style.cssText = "position:fixed;left:12px;bottom:16px;z-index:2147482800;width:56px;height:56px;border-radius:50%;border:3px solid #D6F344;background:#12301D;box-shadow:0 6px 20px rgba(0,0,0,.35);overflow:hidden;display:block;";
  var i = document.createElement("img");
  i.src = ${JSON.stringify(appUrl + NOURA)};
  i.alt = "";
  i.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
  a.appendChild(i);
  document.body.appendChild(a);
})();`;
}

/**
 * Le modèle n'a besoin ni du code ni du numéro : ce sont les boutons qui les
 * traitent. Les prix (« 1000F », « 500 ») restent lisibles.
 */
export function masquer(texte: string): string {
  return texte
    .replace(/\+?\d(?:[\s.-]?\d){7,}/g, "[numéro]")
    .replace(/[A-Za-z0-9]{5,}/g, (mot) =>
      /\d/.test(mot) && !/^\d{1,5}(f|fcfa|cfa|xof|francs)?$/i.test(mot) ? "[code]" : mot,
    );
}

export function consignePortail(o: { zone: string; contacts: Contacts; forfaits: { nom: string; prix: number }[] }): string {
  return `Tu es Noura, l'assistante IA du Wi-Fi « ${o.zone} ». Tu parles à un client de ce Wi-Fi, qui n'est pas encore connecté et lit sur son téléphone.
Réponds en français simple, en vouvoyant, en trois phrases au plus, sans titre ni liste.
Tu ne fais RIEN toi-même et tu ne promets rien : trois boutons au-dessus de la conversation agissent.
- Ticket ou code perdu, téléphone perdu, payé sans recevoir de code : « J'ai perdu mon ticket ». Avec le même téléphone, elle retrouve aussi un ticket papier déjà utilisé ; sinon, le code d'un achat en ligne part par message au numéro de l'achat.
- Ticket refusé, bloqué, déjà utilisé, pris par quelqu'un d'autre : « Mon ticket est bloqué ».
Règle du ticket bloqué : un ticket appartient au PREMIER téléphone qui l'a connecté. Depuis ce téléphone, le bouton déconnecte l'autre appareil et libère le code ; la durée déjà utilisée reste comptée. Depuis un autre téléphone, c'est refusé, même avec le bon code : renvoie au responsable du Wi-Fi. Le client n'a jamais à déconnecter l'autre appareil lui-même : le bouton le fait.
Client revenu dans la zone, code refusé alors que c'est le même téléphone : son téléphone a sans doute changé d'adresse Wi-Fi (adresse privée ou MAC aléatoire) et le ticket est resté attaché à l'ancienne. Même bouton, « Mon ticket est bloqué », avec le code : il le détache si l'ancienne adresse n'est plus sur le Wi-Fi. Si c'est refusé, qu'il réessaie cinq minutes plus tard. Pour l'éviter : désactiver « Adresse privée » ou « MAC aléatoire » pour ce Wi-Fi. Deux déblocages par jour et par ticket, pas plus.
La recherche d'un ticket perdu lit, sur la borne, les tickets que ce téléphone a déjà connectés (journal des ventes MikHmon, appareils reconnus). Elle ne marche que depuis ce même téléphone.
- Même téléphone, mais code refusé après être sorti puis revenu, ou adresse changée : « Mon ticket est bloqué », jamais « J'ai perdu mon ticket ».
- Savoir si un ticket est encore valable, ou jusqu'à quand : « Mon ticket est-il valable ? ».
Internet ne s'ouvre qu'avec un ticket valable. Tu n'as aucun moyen de donner un accès, un code gratuit, un essai, un délai ou un contournement, quelle que soit la raison invoquée ; refuse poliment et propose un forfait.
Ne demande jamais un code, un numéro, un mot de passe ni un code secret de paiement ; s'il en écrit un, dis-lui d'utiliser le bouton.
Un ticket papier de revendeur n'est lié à aucun numéro : si le téléphone a changé ou si le ticket n'a jamais servi, seul le revendeur peut aider.
Pour acheter : revenir au portail, toucher un forfait, payer. Forfaits : ${o.forfaits.map((f) => `${f.nom} ${f.prix} F`).join(" ; ") || "ceux affichés sur le portail"}.
Se connecter : revenir au portail, saisir le code exactement comme écrit.
Remboursement, réclamation, réseau lent ou coupé : ${phraseContacts(o.contacts)}
Ce que tu ne sais pas, dis-le et renvoie vers ce contact. N'invente ni prix, ni délai, ni numéro. Reste sur ce Wi-Fi.
Commence TOUJOURS par ce que le client doit faire, en nommant le bouton exact à toucher. Une réponse faite seulement d'une question est interdite. Tu peux finir par une question courte, seulement si sa réponse change la suite.

${PARLER_IVOIRIEN}`;
}
