export const PROVIDERS = ["paystack", "genius_pay", "pawapay", "saspay", "sebpay"] as const;
export type Provider = (typeof PROVIDERS)[number];
