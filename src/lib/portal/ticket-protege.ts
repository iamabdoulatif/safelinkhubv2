import { createHmac } from "node:crypto";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers, ticketProtections } from "@/lib/db/schema";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { isOrgSmsEnabled, sendOrgSms } from "@/lib/sms/send";
import { peutProteger, rendreTicketProtege } from "./debloquer-ticket";
import { generateOtpCode, OTP_TTL_MS } from "./otp";
import { PHRASES_TICKET } from "./ticket-bloque";

/**
 * « Protéger mon ticket » : le client lie son ticket à son numéro et à un code
 * secret de 4 chiffres. Ni l'adresse MAC, ni le téléphone n'entrent en compte :
 * il le retrouve depuis n'importe quel appareil. Sans SMS, donc dans toutes les
 * zones ; là où les SMS sont activés, ils remplacent un code secret oublié.
 */
type Router = typeof routers.$inferSelect;
export type Reponse = { ok: boolean; texte: string; code?: string; motDePasse?: string; sms?: boolean; attenteSms?: boolean; demande?: boolean };

/** Un ticket de vendeur dure un mois au plus. */
const GARDE_MS = 45 * 86_400_000;
const recente = () => gte(ticketProtections.createdAt, new Date(Date.now() - GARDE_MS));

/** Quatre chiffres se devinent vite depuis une copie de la base : la clé du serveur est nécessaire. */
function empreinte(orgId: string, phone: string, secret: string): string {
  const cle = process.env.AUTH_SECRET;
  if (!cle) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", cle).update(`ticket:${orgId}:${phone}:${secret}`).digest("hex");
}

export function secretRefuse(secret: string, phone: string): string | null {
  if (!/^\d{4}$/.test(secret)) return "Choisissez un code secret de 4 chiffres.";
  if (/^(\d)\1{3}$/.test(secret) || "0123456789".includes(secret) || "9876543210".includes(secret) || phone.endsWith(secret)) {
    return "Ce code secret est trop facile à deviner. Évitez 1234, 0000 et la fin de votre numéro.";
  }
  return null;
}

export async function protegerTicket(router: Router, d: { mac: string; code: string; phone: string; secret: string }): Promise<Reponse> {
  const refus = secretRefuse(d.secret, d.phone);
  if (refus) return { ok: false, texte: refus };
  const { etat, code } = await peutProteger(router, d.code, d.mac);
  if (etat !== "valide") {
    return { ok: false, demande: etat === "pas_premier", texte: etat === "pas_premier" ? "Ce ticket a été connecté sur un autre téléphone : je ne peux le protéger que depuis celui-là." : PHRASES_TICKET[etat] };
  }
  // Un ticket protégé le reste : seul le même numéro peut changer le code secret.
  const pose = await getDb()
    .insert(ticketProtections)
    .values({ orgId: router.orgId, routerId: router.id, code, phone: d.phone, secretHash: empreinte(router.orgId, d.phone, d.secret) })
    .onConflictDoUpdate({
      target: [ticketProtections.routerId, ticketProtections.code],
      set: { secretHash: empreinte(router.orgId, d.phone, d.secret), createdAt: new Date() },
      setWhere: eq(ticketProtections.phone, d.phone),
    })
    .returning({ code: ticketProtections.code });
  if (pose.length === 0) return { ok: false, demande: true, texte: "Ce ticket est déjà protégé avec un autre numéro." };
  return {
    ok: true,
    code,
    texte: "C'est fait, votre ticket est protégé. Si vous le perdez ou changez de téléphone, donnez-moi ce numéro et votre code secret : je vous le rends. Ne donnez ce code secret à personne.",
  };
}

const lignes = (orgId: string, phone: string) =>
  getDb()
    .select({
      code: ticketProtections.code,
      routerId: ticketProtections.routerId,
      zone: routers.name,
      secretHash: ticketProtections.secretHash,
      smsHash: ticketProtections.smsHash,
      smsExpiresAt: ticketProtections.smsExpiresAt,
    })
    .from(ticketProtections)
    .innerJoin(routers, eq(routers.id, ticketProtections.routerId))
    .where(and(eq(ticketProtections.orgId, orgId), eq(ticketProtections.phone, phone), recente()))
    .orderBy(desc(ticketProtections.createdAt))
    .limit(20);

const TROP = "Trop d'essais avec ce numéro aujourd'hui.";

export async function retrouverTicketProtege(router: Router, d: { mac: string; phone: string; secret?: string; codeSms?: string }): Promise<Reponse> {
  const parSms = d.codeSms !== undefined;
  // Compté AVANT de comparer, par numéro : cinq essais par jour sur dix mille codes.
  if (!(await enforcePublicSubmissionRateLimit("portal_secret", `${router.orgId}:${d.phone}${parSms ? ":sms" : ""}`)).allowed) {
    return { ok: false, demande: true, sms: !parSms && (await isOrgSmsEnabled(router.orgId)), texte: TROP };
  }
  const h = empreinte(router.orgId, d.phone, parSms ? `sms:${d.codeSms}` : (d.secret ?? ""));
  const bonnes = (await lignes(router.orgId, d.phone)).filter((l) => (parSms ? l.smsHash === h && !!l.smsExpiresAt && l.smsExpiresAt > new Date() : l.secretHash === h));
  if (bonnes.length === 0) {
    return parSms
      ? { ok: false, attenteSms: true, texte: "Ce code reçu par SMS n'est pas le bon, ou il a plus de cinq minutes." }
      : { ok: false, demande: true, sms: await isOrgSmsEnabled(router.orgId), texte: "Aucun ticket protégé avec ce numéro et ce code secret. Vérifiez les deux." };
  }
  const ici = bonnes.filter((l) => l.routerId === router.id);
  if (ici.length === 0) return { ok: false, texte: `Votre ticket protégé est fait pour une autre zone Wi-Fi : ${bonnes[0].zone}.` };

  const r = await rendreTicketProtege(router, ici.slice(0, 5).map((l) => l.code), d.mac);
  if (!["valide", "libere", "deja_connecte", "mot_de_passe"].includes(r.etat)) return { ok: false, demande: r.etat === "trop", texte: PHRASES_TICKET[r.etat] };
  if (parSms) {
    await getDb()
      .update(ticketProtections)
      .set({ smsHash: null, smsExpiresAt: null })
      .where(and(eq(ticketProtections.orgId, router.orgId), eq(ticketProtections.phone, d.phone)));
  }
  return {
    ok: true,
    code: r.code,
    motDePasse: r.motDePasse,
    texte: r.etat === "libere" ? "Voici votre ticket. Je l'ai détaché de l'autre appareil ; le temps déjà utilisé reste compté." : "Voici votre ticket protégé, il est encore bon :",
  };
}

/** Code secret oublié. La réponse est la même que le numéro soit connu ou non. */
export async function envoyerCodeSms(router: Router, phone: string): Promise<Reponse> {
  if (!(await isOrgSmsEnabled(router.orgId))) return { ok: false, demande: true, texte: "Les SMS ne sont pas activés sur ce Wi-Fi." };
  if (!(await enforcePublicSubmissionRateLimit("portal_renvoi", phone)).allowed) return { ok: false, demande: true, texte: "Plusieurs SMS sont déjà partis vers ce numéro. Réessayez dans une heure." };
  const reponse: Reponse = { ok: true, attenteSms: true, texte: "Si ce numéro protège un ticket, un code vient de partir par SMS. Tapez-le ici, il est valable cinq minutes." };
  if ((await lignes(router.orgId, phone)).length === 0) return reponse;
  const otp = generateOtpCode();
  await getDb()
    .update(ticketProtections)
    .set({ smsHash: empreinte(router.orgId, phone, `sms:${otp}`), smsExpiresAt: new Date(Date.now() + OTP_TTL_MS) })
    .where(and(eq(ticketProtections.orgId, router.orgId), eq(ticketProtections.phone, phone)));
  const envoi = await sendOrgSms({ orgId: router.orgId, to: phone, content: `${otp} : votre code pour retrouver votre ticket Wi-Fi. Valable 5 minutes. Ne le donnez a personne.` });
  return envoi.ok ? reponse : { ok: false, demande: true, texte: "Le SMS n'a pas pu partir." };
}

/** Ménage de nuit : un numéro ne se garde pas plus longtemps que son ticket. */
export const menageProtections = () => getDb().delete(ticketProtections).where(lt(ticketProtections.createdAt, new Date(Date.now() - GARDE_MS)));
