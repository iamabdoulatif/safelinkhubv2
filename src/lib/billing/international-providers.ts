// Module "plain" partagé client/serveur : libellés des moyens internationaux.
export const INTL_PROVIDERS = [
  { id: "stripe", label: "Carte bancaire (Stripe)", hint: "Visa, Mastercard" },
  { id: "binance", label: "Binance Pay", hint: "USDT, USDC et autres cryptos" },
] as const;

export type IntlProvider = (typeof INTL_PROVIDERS)[number]["id"];

export function isIntlProvider(value: string): value is IntlProvider {
  return INTL_PROVIDERS.some((p) => p.id === value);
}

/** Équivalent en euros, pour un payeur étranger : parité FIXE du franc CFA. */
export function formatEurFromFcfa(amountFcfa: number): string {
  return `${(amountFcfa / 655.957).toFixed(2).replace(".", ",")} €`;
}
