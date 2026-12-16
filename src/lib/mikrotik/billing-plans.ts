// Plain shared module (no "use server") so this price table can be
// imported both by the server action in port-forward.ts and directly by
// client components (DirectAccessSection) to display prices — a "use
// server" file may only export async functions, so a plain object/type
// like this can't live there (see the "use server" comment in
// port-forward.ts for the bug this caused once already).

export type BillingPeriod = "monthly" | "quarterly" | "semiannual" | "yearly";

// Flat price per period regardless of service (WinBox/WebFig/SSH/MikHmon
// all cost the same) — XOF, admin-set. Charged to the org's wallet (see
// lib/wallet/actions.ts) when an admin explicitly activates a plan through
// the authenticated enablePortForward action.
export const PERIOD_PRICE_CENTS: Record<BillingPeriod, number> = {
  monthly: 500,
  quarterly: 1300,
  semiannual: 2700,
  yearly: 5800,
};

export const BILLING_PERIOD_MONTHS: Record<BillingPeriod, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
};

/** Achat cumulable : la période achetée part de l'expiration en cours tant
 * qu'elle est à venir (5 jours restants + 1 mois ≈ 35 jours), sinon de
 * maintenant — un accès déjà expiré ne fait pas payer des jours perdus. */
export function cumulatedExpiry(current: Date | null, period: BillingPeriod, now = new Date()): Date {
  const from = new Date(Math.max(now.getTime(), current?.getTime() ?? 0));
  from.setMonth(from.getMonth() + BILLING_PERIOD_MONTHS[period]);
  return from;
}
