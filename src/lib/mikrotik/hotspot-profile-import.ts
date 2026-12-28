import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { packages, routers } from "@/lib/db/schema";
import type { RouterOSClient } from "./client";
import { packageProfileName } from "./package-voucher-profile";

/**
 * Adopte les forfaits d'un MikroTik configuré À LA MAIN (MikHmon), pour que le
 * portail captif affiche SES tarifs réels.
 *
 * L'auto-setup pousse les forfaits de la base VERS le routeur ; un routeur
 * configuré à la main n'a jamais fait ce trajet, donc aucune ligne `packages`
 * ne lui est rattachée et le portail retombe sur les forfaits « legacy » de
 * l'org — ceux d'un autre site, aux tarifs différents. Constaté en prod : un
 * routeur vendait 01-MOIS à 2 000 F pendant que son portail affichait 3 000 F.
 * On lit donc le tarif là où il fait foi pour ce genre de routeur : le profil
 * hotspot lui-même.
 */

export type ImportedHotspotPlan = {
  name: string;
  priceCents: number;
  durationValue: number;
  durationUnit: string;
};

// MikHmon encode le tarif et la validité DANS le script on-login du profil :
//   :put (",remc,<prix>,<durée>,<prix de vente>,,Enable,")
// C'est la même convention que voucher-profiles.ts écrit à l'aller ; on la relit
// ici au retour plutôt que de deviner d'après le nom du profil (« 01-MOIS » ne
// dit rien du prix, et les noms sont libres). `rem`, `ntf` et `ntfc` sont les
// autres modes d'expiration de MikHmon.
const MIKHMON_ON_LOGIN_RE = /,(?:remc?|ntfc?),([^,]*),(\d+)([mhdw]),([^,]*),/;

/** Le prix est une saisie LIBRE dans MikHmon : « 200 », « 200F », « 1 000 FCFA ». */
function parsePrice(raw: string): number | null {
  const m = /^\s*(\d{1,3}(?:[ .]\d{3})+|\d{1,9})\s*(?:f|frs?|cfa|f ?cfa|xof)?\s*$/i.exec(raw);
  return m ? Number(m[1].replace(/[ .]/g, "")) : null;
}

/** Jours → semaines/mois quand la durée tombe juste, pour retrouver les
 *  libellés usuels (7j → « 01 Semaine », 30j → « 01 Mois ») plutôt que « 30 Jours ». */
function normalizeDuration(value: number, code: string): { durationValue: number; durationUnit: string } {
  if (code === "m") return { durationValue: value, durationUnit: "Minutes" };
  if (code === "h") return { durationValue: value, durationUnit: "Hours" };
  if (code === "w") return { durationValue: value, durationUnit: "Weeks" };
  if (value > 0 && value % 30 === 0) return { durationValue: value / 30, durationUnit: "Months" };
  if (value > 0 && value % 7 === 0) return { durationValue: value / 7, durationUnit: "Weeks" };
  return { durationValue: value, durationUnit: "Days" };
}

export function parseHotspotProfilePlan(name: string, onLogin: string): ImportedHotspotPlan | null {
  const match = MIKHMON_ON_LOGIN_RE.exec(onLogin);
  if (!match) return null;
  // Prix illisible : celui « de vente », juste après, est parfois le seul rempli.
  const priceCents = parsePrice(match[1]) ?? parsePrice(match[4]);
  const durationValue = Number(match[2]);
  // Un profil à 0 F n'est pas vendable (promo/interne) — l'afficher inviterait à
  // « payer » zéro. Idem pour une durée nulle : rien à vendre.
  if (!priceCents) return null;
  if (!Number.isFinite(durationValue) || durationValue <= 0) return null;
  return { name, ...normalizeDuration(durationValue, match[3]), priceCents };
}

/** Lit les profils hotspot du routeur et n'en garde que les forfaits vendables. */
export async function readRouterHotspotPlans(
  client: RouterOSClient,
  timeoutMs = 30000,
): Promise<ImportedHotspotPlan[]> {
  const rows = await client.talk(
    ["/ip/hotspot/user/profile/print", "=.proplist=name,on-login"],
    timeoutMs,
  );
  const plans: ImportedHotspotPlan[] = [];
  for (const row of rows) {
    const name = (row.name ?? "").trim();
    // ROAM-… : offres multi-zones, vendues par le roaming et pas par cette zone.
    if (!name || name === "default" || name.startsWith("ROAM-")) continue;
    const plan = parseHotspotProfilePlan(name, row["on-login"] ?? "");
    if (plan) plans.push(plan);
  }
  return plans;
}

/**
 * Forfaits du routeur que la plateforme ne connaît pas encore. Écarte ceux déjà
 * enregistrés (même désactivés), les noms de `seen`, les doublons de durée ET de
 * prix, et le profil que la vente crée elle-même pour un forfait (« 04-JOURS »
 * pour « 04-JOURS-500F ») : sans cela, chaque vente ajouterait un double.
 */
export function missingPlans(
  onRouter: ImportedHotspotPlan[],
  known: ImportedHotspotPlan[],
  seen: readonly string[] = [],
): ImportedHotspotPlan[] {
  const names = new Set([...known.map((p) => p.name), ...seen].map((n) => n.toLowerCase()));
  for (const p of known) {
    const derived = packageProfileName(p.durationValue, p.durationUnit);
    if (derived) names.add(derived.toLowerCase());
  }
  const offer = (p: ImportedHotspotPlan) => `${p.durationValue}|${p.durationUnit}|${p.priceCents}`;
  const offers = new Set(known.map(offer));
  return onRouter.filter((p) => {
    if (names.has(p.name.toLowerCase()) || offers.has(offer(p))) return false;
    names.add(p.name.toLowerCase());
    offers.add(offer(p));
    return true;
  });
}

export type HotspotPlanImportResult = {
  imported: ImportedHotspotPlan[];
  skipped: "already-managed" | "no-priced-profile" | null;
};

/**
 * Rattache au routeur les forfaits créés dans MikHmon qui manquent à la
 * plateforme. N'écrase et ne réactive jamais un forfait existant.
 *
 * `routers.hotspot_plans_seen` retient les noms déjà lus : un forfait retiré de
 * la plateforme ne revient pas tout seul. NULL = routeur d'avant cette reprise :
 * ses profils peuvent dater de plusieurs grilles, on n'y met rien en vente sans
 * que le gérant le demande (`force`, page Forfaits), sauf s'il n'a aucun forfait.
 */
export async function importRouterHotspotPlans(
  client: RouterOSClient,
  routerId: string,
  orgId: string,
  timeoutMs = 30000,
  { force = false }: { force?: boolean } = {},
): Promise<HotspotPlanImportResult> {
  const plans = await readRouterHotspotPlans(client, timeoutMs);
  if (plans.length === 0) return { imported: [], skipped: "no-priced-profile" };

  return getDb().transaction(async (tx) => {
    // Verrou : la sonde et l'auto-setup peuvent importer au même moment.
    const [router] = await tx
      .select({ seen: routers.hotspotPlansSeen })
      .from(routers)
      .where(and(eq(routers.id, routerId), eq(routers.orgId, orgId)))
      .for("update");
    if (!router) return { imported: [], skipped: "already-managed" as const };
    const known = await tx
      .select({
        name: packages.name,
        priceCents: packages.priceCents,
        durationValue: packages.durationValue,
        durationUnit: packages.durationUnit,
      })
      .from(packages)
      .where(and(eq(packages.orgId, orgId), eq(packages.routerId, routerId)));
    if (!force && router.seen === null && known.length > 0) {
      return { imported: [], skipped: "already-managed" as const };
    }

    const imported = missingPlans(plans, known, force ? [] : (router.seen ?? []));
    if (imported.length > 0) {
      // Les lignes « legacy » (routerId=null) restent intactes : d'autres
      // routeurs de l'org retombent encore dessus. On ajoute, on n'adopte pas.
      await tx.insert(packages).values(
        imported.map((plan) => ({
          orgId,
          routerId,
          name: plan.name,
          priceCents: plan.priceCents,
          durationValue: plan.durationValue,
          durationUnit: plan.durationUnit,
        })),
      );
    }
    const seen = [...new Set([...(router.seen ?? []), ...plans.map((p) => p.name)])];
    if (seen.length !== router.seen?.length) {
      await tx.update(routers).set({ hotspotPlansSeen: seen }).where(eq(routers.id, routerId));
    }
    return { imported, skipped: null };
  });
}
