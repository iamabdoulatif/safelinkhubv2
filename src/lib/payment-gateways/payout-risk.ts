// Score antifraude d'une demande de retrait + délai de réserve. Pur (testé) :
// les faits sont lus par payout-flow.ts, la décision est prise ici.
//
// ponytail: règles fixes pondérées, pas de modèle appris. Suffisant tant que
// le volume se compte en dizaines de retraits par jour ; à revoir (historique
// d'appareil/IP, vitesse inter-org) si la fraude réelle contourne ces règles.

export type PayoutRiskFacts = {
  amountFcfa: number;
  /** Aucun retrait réussi vers ce numéro auparavant. */
  newBeneficiary: boolean;
  /** Âge de l'organisation, en jours. */
  orgAgeDays: number;
  /** Retraits demandés ces dernières 24 h (hors refusés/annulés). */
  countLast24h: number;
  /** Montant demandé ces dernières 24 h, hors demande en cours. */
  amountLast24h: number;
  /** Moyenne des retraits réussis précédents (null si aucun). */
  avgPastFcfa: number | null;
  kycApproved: boolean;
  /** Devise hors FCFA (GHS, KES…) : les seuils en FCFA ne valent rien → validation manuelle. */
  foreignCurrency?: boolean;
};

export type PayoutRisk = { score: number; reasons: string[]; requiresApproval: boolean; holdHours: number };

/** Au-delà : validation manuelle par le superadmin. */
export const APPROVAL_THRESHOLD = 60;
/** Réserve avant exécution, selon le score : le titulaire peut annuler pendant ce temps. */
export const HOLD_HOURS = { low: 1, medium: 24 } as const;

export function scorePayout(f: PayoutRiskFacts): PayoutRisk {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  if (f.newBeneficiary) add(30, "Numéro bénéficiaire jamais payé");
  if (f.orgAgeDays < 30) add(20, "Organisation créée il y a moins de 30 jours");
  if (f.amountFcfa >= 200_000) add(25, "Montant élevé (≥ 200 000 FCFA)");
  else if (f.avgPastFcfa !== null && f.amountFcfa > 3 * f.avgPastFcfa) add(15, "Montant > 3× la moyenne des retraits");
  if (f.countLast24h >= 3) add(20, "3 retraits ou plus en 24 h");
  if (f.amountLast24h + f.amountFcfa > 500_000) add(20, "Plus de 500 000 FCFA en 24 h");
  if (!f.kycApproved) add(10, "Identité non vérifiée");
  // ponytail: pas de conversion de devise ; validation manuelle systématique
  // hors FCFA tant que ces retraits restent rares.
  if (f.foreignCurrency) reasons.push("Devise hors FCFA : validation manuelle");

  score = Math.min(score, 100);
  return {
    score,
    reasons,
    requiresApproval: score >= APPROVAL_THRESHOLD || Boolean(f.foreignCurrency),
    holdHours: score < 30 ? HOLD_HOURS.low : HOLD_HOURS.medium,
  };
}
