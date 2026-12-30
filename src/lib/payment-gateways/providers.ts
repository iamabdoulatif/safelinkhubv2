export const PROVIDERS = ["paystack", "genius_pay", "pawapay", "saspay", "sebpay", "feexpay", "paydunya"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Celles du portail d'abord, les retraits seulement ensuite. */
export const MERCHANT_ORDER: Provider[] = ["genius_pay", "saspay", "sebpay", "feexpay", "paydunya", "paystack", "pawapay"];

export const PROVIDER_LOGOS: Record<Provider, { src: string; width: number; height: number }> = {
  paystack: { src: "/Paystack.png", width: 1354, height: 626 },
  genius_pay: { src: "/geniuspay.svg", width: 712, height: 205 },
  pawapay: { src: "/pawapay.svg", width: 714, height: 153 },
  saspay: { src: "/saspay.jpeg", width: 409, height: 123 },
  sebpay: { src: "/sebpay.svg", width: 784, height: 272 },
  feexpay: { src: "/feexpay.webp", width: 720, height: 160 },
  paydunya: { src: "/paydunya.png", width: 923, height: 224 },
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  genius_pay: "Genius Pay",
  paystack: "Paystack",
  pawapay: "PawaPay",
  saspay: "SasPay",
  sebpay: "SebPay",
  feexpay: "FeexPay",
  paydunya: "PayDunya",
};
