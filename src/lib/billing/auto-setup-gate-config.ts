// TEMPORAIRE — configuration de la porte de monétisation manuelle de
// l'Auto-Setup. Module "plain" (pas de "use server") : les helpers purs et
// les libellés sont importables côté client (modal) ; getAutoSetupGateConfig()
// lit process.env et n'est appelé QUE côté serveur.
// TODO: Remplacer par système de paiement intégré.

export type AutoSetupOffer = "mobile_money" | "simple";

/** Les deux offres, dans l'ordre d'affichage. Leur prix vit en base (auto-setup-prices.ts). */
export const AUTO_SETUP_OFFERS: { id: AutoSetupOffer; label: string; text: string; features: string[] }[] = [
  {
    id: "mobile_money",
    label: "Hotspot avec Mobile Money",
    text: "Vos clients achètent leur forfait sur le portail.",
    features: [
      "Routeur MikroTik et serveur hotspot configurés",
      "Portail captif avec paiement Mobile Money",
      "Profils utilisateurs et tarifs",
      "Paramètres réseau générés automatiquement",
    ],
  },
  {
    id: "simple",
    label: "Hotspot simple",
    text: "Vos clients se connectent avec un ticket.",
    features: [
      "Routeur MikroTik et serveur hotspot configurés",
      "Portail captif simple",
      "Profils utilisateurs et tarifs",
      "Système de tickets",
    ],
  },
];

export function isAutoSetupOffer(value: unknown): value is AutoSetupOffer {
  return AUTO_SETUP_OFFERS.some((o) => o.id === value);
}

export type AutoSetupPrices = { mobileMoneyFcfa: number; simpleFcfa: number; dualWanFcfa: number };

export const DEFAULT_AUTO_SETUP_PRICES: AutoSetupPrices = { mobileMoneyFcfa: 15000, simpleFcfa: 12000, dualWanFcfa: 25000 };

/** Bornes de saisie : une faute de frappe ne doit pas offrir ni bloquer l'installation. */
export const MIN_PRICE_FCFA = 500;
export const MAX_PRICE_FCFA = 1_000_000;

export type PaymentMethodId = "wave" | "orange" | "moov" | "mtn";

export const PAYMENT_METHODS: { id: PaymentMethodId; label: string }[] = [
  { id: "wave", label: "Wave" },
  { id: "orange", label: "Orange Money" },
  { id: "moov", label: "Moov Money" },
  { id: "mtn", label: "MTN MoMo" },
];

export function isPaymentMethod(value: string): value is PaymentMethodId {
  return PAYMENT_METHODS.some((m) => m.id === value);
}

export type AutoSetupGateConfig = {
  /** Format international sans "+" ni espaces (attendu par wa.me). */
  whatsappNumber: string;
  /** Destinataire de l'email d'autorisation (serveur uniquement). */
  adminEmail: string | null;
};

/** Lit la config depuis l'environnement. À n'appeler que côté serveur. */
export function getAutoSetupGateConfig(): AutoSetupGateConfig {
  return {
    whatsappNumber: (process.env.AUTO_SETUP_WHATSAPP_NUMBER || "2250709100552").replace(/[^0-9]/g, ""),
    adminEmail: process.env.AUTO_SETUP_ADMIN_EMAIL || null,
  };
}

/**
 * Tarif en XOF : l'offre donne le socle, l'option dual WAN s'y ajoute. UN SEUL
 * montant, donc un seul paiement pour toute l'installation.
 */
export function autoSetupPriceFcfa(prices: AutoSetupPrices, offer: AutoSetupOffer, dualWan = false): number {
  const base = offer === "simple" ? prices.simpleFcfa : prices.mobileMoneyFcfa;
  return dualWan ? base + prices.dualWanFcfa : base;
}

/**
 * L'autorisation couvre-t-elle l'option dual WAN ? L'option est notée sur la
 * demande : un changement de prix ne retire rien à qui a payé. Avant les offres,
 * seul le montant en témoignait, aux tarifs de l'époque.
 */
export function dualWanPaidFor(row: { dualWan: boolean | null; amountFcfa: number; supportsContainers: boolean }): boolean {
  return row.dualWan ?? row.amountFcfa >= (row.supportsContainers ? 15000 : 10000) + 25000;
}

export function formatFcfa(amount: number): string {
  return `${amount.toLocaleString("fr-FR")} XOF`;
}

/** Ce qui a été acheté ; les demandes d'avant les offres gardent leur ancien libellé. */
export function offerLabel(offer: string | null, supportsContainers: boolean): string {
  return AUTO_SETUP_OFFERS.find((o) => o.id === offer)?.label ?? (supportsContainers ? "Avec container" : "Sans container (ex : RB951)");
}

/** Lien wa.me pré-rempli. `number` doit être en format international sans "+". */
export function buildWhatsappLink(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
