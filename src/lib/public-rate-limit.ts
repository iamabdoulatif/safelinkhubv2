import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { publicSubmissionAttempts } from "@/lib/db/schema";
import { getClientIp } from "@/lib/auth/client-ip";

export const PUBLIC_SUBMISSION_WINDOW_MINUTES = 60;
/* Cinq envois par heure conviennent à un formulaire, pas à une conversation :
   un échange normal avec l'assistant fait dix à vingt messages, et le compteur
   l'aurait coupé au milieu. Le seuil est donc par usage — la fenêtre, elle,
   reste commune.
   Les seuils du portail sont PAR SITE, pas par personne : tous les clients
   d'un hotspot sortent par l'IP WAN du routeur (NAT), et ceux en data mobile
   par l'IP CGNAT de l'opérateur. Un achat consomme ~1 commande et 2 à 4
   appels paiement (préparation Wave, choix du moyen, voie de paiement).
   ponytail: plafond par IP partagée ; passer à IP+commande si un site
   dépasse ~100 achats/h. */
const PUBLIC_SUBMISSION_MAX_ATTEMPTS: Record<PublicSubmissionBucket, number> = {
  contact: 5,
  testimonial: 5,
  recover: 30,
  chat: 30,
  chat_voix: 30,
  chat_parole: 90,
  // Conversation à voix haute : un tour toutes les 20 à 30 secondes.
  agent: 150,
  agent_voix: 200,
  // Une réponse lue compte deux à cinq morceaux.
  agent_parole: 500,
  // Recherche sur internet : facturée à l'appel, en plus du modèle.
  agent_internet: 20,
  // Lecture de document : facturée à la page.
  agent_document: 30,
  portal_order: 150,
  portal_payment: 400,
  portal_sms: 30,
  // Assistante du portail. Conversation facturée ; vérification qui ouvre une
  // connexion au routeur (et freine qui essaierait des codes au hasard).
  portal_noura: 120,
  portal_ticket: 120,
  portal_voix: 90,
  portal_parole: 200,
  // Une photo : un appel au modèle avec image.
  portal_photo: 60,
  // Comptés par NUMÉRO et par TICKET, pas par IP.
  portal_renvoi: 3,
  // Par JOUR (FENETRES) : deux déblocages d'un même ticket, pas plus.
  portal_liberer: 2,
  // Par téléphone et par jour, puis par zone : chaque demande dérange le gérant.
  portal_demande: 3,
  portal_demande_zone: 15,
  // Essais du code secret d'un ticket protégé, par numéro et par jour.
  portal_secret: 5,
  auth_email: 10,
};
const PUBLIC_SUBMISSION_PRUNE_AFTER_HOURS = 24;
/** Fenêtres autres que l'heure, en minutes ; au plus la durée de conservation ci-dessus. */
const FENETRES: Partial<Record<PublicSubmissionBucket, number>> = { portal_liberer: 24 * 60, portal_demande: 24 * 60, portal_secret: 24 * 60 };

export type PublicSubmissionBucket =
  | "contact"
  | "testimonial"
  | "recover"
  | "chat"
  | "chat_voix"
  | "chat_parole"
  | "agent"
  | "agent_voix"
  | "agent_parole"
  | "agent_internet"
  | "agent_document"
  | "portal_order"
  | "portal_payment"
  | "portal_sms"
  | "portal_noura"
  | "portal_ticket"
  | "portal_voix"
  | "portal_parole"
  | "portal_photo"
  | "portal_renvoi"
  | "portal_liberer"
  | "portal_demande"
  | "portal_secret"
  | "portal_demande_zone"
  | "auth_email";

type PublicSubmissionRateLimitResult =
  | { allowed: true }
  | { allowed: false; error: string; retryAfterSeconds: number };

export async function checkPublicSubmissionRateLimit(
  bucket: PublicSubmissionBucket,
  ipAddress: string,
): Promise<PublicSubmissionRateLimitResult> {
  const db = getDb();
  const minutes = FENETRES[bucket] ?? PUBLIC_SUBMISSION_WINDOW_MINUTES;
  const windowStart = new Date(Date.now() - minutes * 60_000);
  const [attempts] = await db
    .select({ count: sql<number>`count(*)` })
    .from(publicSubmissionAttempts)
    .where(
      and(
        eq(publicSubmissionAttempts.bucket, bucket),
        eq(publicSubmissionAttempts.ipAddress, ipAddress),
        gte(publicSubmissionAttempts.createdAt, windowStart),
      ),
    );

  if (Number(attempts?.count ?? 0) >= PUBLIC_SUBMISSION_MAX_ATTEMPTS[bucket]) {
    return {
      allowed: false,
      retryAfterSeconds: minutes * 60,
      error: "Trop de soumissions récentes. Réessayez plus tard.",
    };
  }
  return { allowed: true };
}

async function recordPublicSubmissionAttempt(
  bucket: PublicSubmissionBucket,
  ipAddress: string,
): Promise<void> {
  const db = getDb();
  await db.insert(publicSubmissionAttempts).values({ bucket, ipAddress });

  const pruneBefore = new Date(Date.now() - PUBLIC_SUBMISSION_PRUNE_AFTER_HOURS * 60 * 60_000);
  await db.delete(publicSubmissionAttempts).where(lt(publicSubmissionAttempts.createdAt, pruneBefore));
}

export async function enforcePublicSubmissionRateLimit(
  bucket: PublicSubmissionBucket,
  /** Clé de comptage ; l'IP par défaut. L'agent compte par utilisateur connecté. */
  key?: string,
): Promise<PublicSubmissionRateLimitResult> {
  const ipAddress = key ?? (await getClientIp());
  const limit = await checkPublicSubmissionRateLimit(bucket, ipAddress);
  if (!limit.allowed) return limit;
  await recordPublicSubmissionAttempt(bucket, ipAddress);
  return { allowed: true };
}
