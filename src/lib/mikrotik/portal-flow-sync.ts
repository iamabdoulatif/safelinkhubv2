// SELF-HEAL du flux de paiement du portail, au fil des synchros.
//
// Le flux de paiement (sendOtp/startPayment…) est BAQUÉ dans login.html à
// l'installation. Depuis 2026-12-01 la vérification du numéro par code SMS est
// désactivée sur tout le SaaS : le serveur (/plans) le dit déjà en direct, donc
// les portails déjà posés affichent « Payer » dès que /plans répond. Il reste un
// bref « Recevoir le code » avant cette réponse, cuit dans la vieille page.
//
// Pour l'effacer PARTOUT sans SSH de masse risqué, on re-pousse login.html
// (qui porte désormais SMS_ON=false par défaut) UNE fois par routeur, au fil des
// synchros : idempotent (routers.portal_flow_version), non-fatal, repris
// automatiquement si le routeur était injoignable, et BORNÉ par process pour ne
// pas provoquer de pic de connexions au relais (cf. relay-ssh-handshake-storm).
//
// On réutilise l'installation éprouvée (le bouton « Reposer le portail ») plutôt
// que d'écrire un second chemin d'écriture : elle re-rend login.html côté app
// avec le flux courant et le re-pousse. Zéro risque de config baquée fausse.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { captiveTemplates, organizations, routers } from "@/lib/db/schema";
import { getAppUrl } from "@/lib/net/app-url";
import { portailAReposer } from "@/lib/captive-templates/portail-a-reposer";

/** À bumper pour re-soigner tout le parc (une passe par routeur). */
// noura-2 : la bulle Noura est gravée dans login.html, et la page est allégée.
export const PORTAL_FLOW_VERSION = "noura-2";
/** Marque des routeurs sans modèle à reposer : seule la bulle y est ajoutée. */
export const BULLE_SEULE = `${PORTAL_FLOW_VERSION}-bulle`;

/** Déploiement PROGRESSIF : au plus N re-poses par fenêtre de 10 min. Chaque
 * re-pose ouvre une connexion au routeur (installTemplateOnRouter) ; sans
 * plafond, la première synchro après déploiement en ouvrirait une pour CHAQUE
 * routeur non encore soigné du même passage — un pic de handshakes au relais.
 * Le reste du parc est soigné aux fenêtres suivantes (~50 routeurs en 2 h ; un
 * plafond par process n'en soignait que 4 par déploiement). Même esprit que
 * IMAGE_UPDATE_MAX_PER_WINDOW. */
const MAX_HEALS_PER_WINDOW = 4;
const HEAL_WINDOW_MS = 10 * 60_000;
let recentHeals: number[] = [];

/** Tests uniquement : vide la fenêtre. */
export function resetPortalFlowHealStateForTests(): void {
  recentHeals = [];
}

/**
 * Re-pousse le portail de CE routeur une seule fois (par version), s'il en a un.
 * Ne lève jamais : un échec ne doit pas faire échouer la synchro.
 */
export async function reconcilePortalFlowOnce(routerId: string): Promise<void> {
  const db = getDb();
  const [router] = await db
    .select({
      id: routers.id,
      orgId: routers.orgId,
      captiveTemplateId: routers.captiveTemplateId,
      flow: routers.portalFlowVersion,
      noura: routers.portalNoura,
    })
    .from(routers)
    .where(eq(routers.id, routerId))
    .limit(1);
  // Jamais vu, ou déjà soigné à cette version : rien à faire (idempotent).
  if (!router || router.flow === BULLE_SEULE) return;

  const stamp = (version = PORTAL_FLOW_VERSION) =>
    db
      .update(routers)
      .set({ portalFlowVersion: version })
      .where(eq(routers.id, routerId))
      .catch(() => {});

  // Quel portail re-poser (assigné au routeur, sinon défaut de l'org) ?
  const modeles = await db
    .select({
      id: captiveTemplates.id,
      name: captiveTemplates.name,
      isDefault: captiveTemplates.isDefault,
      templateType: captiveTemplates.templateType,
    })
    .from(captiveTemplates)
    .where(eq(captiveTemplates.orgId, router.orgId));

  const verdict = portailAReposer(router.captiveTemplateId, modeles);
  if (verdict.ok && router.flow === PORTAL_FLOW_VERSION) return;
  if (!verdict.ok && !router.noura) return; // Noura coupée sur cette zone

  // Plafond atteint : différé à la fenêtre suivante (NON marqué → sera repris).
  const now = Date.now();
  recentHeals = recentHeals.filter((t) => now - t < HEAL_WINDOW_MS);
  if (recentHeals.length >= MAX_HEALS_PER_WINDOW) return;
  recentHeals.push(now);

  // Aucun modèle à reposer (page propre à la zone, compte sans modèle par
  // défaut) : on garde sa page et on y ajoute seulement la bulle Noura. Avant,
  // ces routeurs étaient marqués « à jour » sans que rien n'y soit posé.
  if (!verdict.ok) {
    const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, router.orgId)).limit(1);
    if (!org) return;
    const { connectToRouter } = await import("./router-sync");
    const { graverBulle } = await import("./bulle-page");
    const [complet] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
    const client = await connectToRouter(complet);
    try {
      await graverBulle(client, { appUrl: getAppUrl(), slug: org.slug, routerId });
    } catch (err) {
      // RouterOS 6 ne sait pas lire ses fichiers par l'API : inutile d'y revenir.
      if (!(err instanceof Error && /no such command/i.test(err.message))) throw err;
    } finally {
      client.close();
    }
    await stamp(BULLE_SEULE);
    return;
  }

  // Import dynamique : évite le cycle router-sync → portal-flow-sync → actions
  // → router-sync (actions importe connectToRouter de router-sync).
  const { installTemplateForOrg } = await import("@/lib/captive-templates/install-on-router");
  const res = await installTemplateForOrg(routerId, verdict.templateId, router.orgId);

  // On ne marque QUE sur succès. Échec (routeur injoignable, hotspot absent,
  // hiccup) : pas de marque → repris à la prochaine synchro réussie.
  if (!("error" in res) || !res.error) await stamp();
}
