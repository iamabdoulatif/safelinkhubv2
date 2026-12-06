// Score antifraude d'une demande de retrait + délai de réserve. Le superadmin
// valide TOUS les retraits (décision du 06/12/2026) : le score l'éclaire et
// fixe la réserve après validation (holdHoursFor). Pur (testé) : les faits sont lus par payout-flow.ts, la décision est prise ici.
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
  /** Devise hors FCFA (GHS, KES…) : les seuils en FCFA ne valent rien. */
  foreignCurrency?: boolean;
};

export type PayoutRisk = { score: number; reasons: string[] };

/** Réserve avant exécution, selon le score : le titulaire peut annuler pendant ce temps. */
export const HOLD_HOURS = { low: 1, medium: 24 } as const;
export const holdHoursFor = (score: number) => (score < 30 ? HOLD_HOURS.low : HOLD_HOURS.medium);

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
  // ponytail: pas de conversion de devise ; les seuils FCFA ne s'appliquent pas.
  if (f.foreignCurrency) reasons.push("Devise hors FCFA : seuils non applicables");

  score = Math.min(score, 100);
  return { score, reasons };
}
