// Apps de paiement (Côte d'Ivoire) : où les télécharger, comment les ouvrir,
// et le code USSD pour qui n'a pas l'app. Identifiants vérifiés le 07/12/2026
// (Google Play + API iTunes, boutique ci).

export type OperatorApp = {
  /** Nom de l'app tel qu'affiché dans les boutiques. */
  app: string;
  /** Paquet Google Play. */
  android: string;
  /** Identifiant App Store (apps.apple.com/ci/app/idNNN). */
  ios: string;
  /** Menu USSD du porte-monnaie (sans app, sans internet), ou null. */
  ussd: string | null;
  /** Lien d'app VÉRIFIÉ (hôte/chemin, sans https://) que l'app déclare dans
   *  son manifeste : l'ouvre en direct, sans passer par le Play Store. */
  appLink?: string;
};

export const OPERATOR_APPS: Record<string, OperatorApp> = {
  wave: { app: "Wave", android: "com.wave.personal", ios: "1523884528", ussd: null },
  orange_money: { app: "Orange Max it", android: "com.orange.myorange.oci", ios: "1061120855", ussd: "#144#" },
  // mtnmymomo.onelink.me : lien AppsFlyer de MTN, déclaré pour mtnft.momo.consumer
  // dans https://mtnmymomo.onelink.me/.well-known/assetlinks.json (07/12/2026).
  mtn_money: {
    app: "MoMo app",
    android: "mtnft.momo.consumer",
    ios: "6532622230",
    ussd: "*133#",
    appLink: "mtnmymomo.onelink.me/XJOt/ODC",
  },
  moov_money: { app: "Moov Money CI", android: "ci.moovmoney.mmpayapi", ios: "6736658717", ussd: "*155#" },
  djamo: { app: "Djamo", android: "com.djamo.app", ios: "1504072402", ussd: null },
};

export function storeHref(app: OperatorApp, ios: boolean): string {
  return ios
    ? `https://apps.apple.com/ci/app/id${app.ios}`
    : `https://play.google.com/store/apps/details?id=${app.android}`;
}

/**
 * Android : OUVRE l'app si installée, sinon sa fiche Play Store.
 * - Avec `appLink` : intent https ciblé sur le paquet → l'app s'ouvre EN DIRECT.
 * - Sans : Chrome refuse un intent vers l'écran principal d'une app (catégorie
 *   BROWSABLE imposée) ; on passe par le Play Store (market://launch), qui sait
 *   lancer n'importe quel paquet installé.
 */
export function appLaunchHref(app: OperatorApp, fallbackUrl?: string): string {
  // Repli (app absente, lien d'app seulement) : notre page + #sans-app → le
  // portail bascule sur le code USSD au lieu d'envoyer au Play Store.
  const fallback = encodeURIComponent(fallbackUrl ?? storeHref(app, false));
  if (app.appLink) {
    return `intent://${app.appLink}#Intent;scheme=https;package=${app.android};S.browser_fallback_url=${fallback};end`;
  }
  return `intent://launch?id=${app.android}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${fallback};end`;
}

/** Lien tel: d'un code USSD (# encodé : sinon tronqué en fragment). */
export function ussdHref(code: string): string {
  return `tel:${code.replace(/#/g, "%23")}`;
}
