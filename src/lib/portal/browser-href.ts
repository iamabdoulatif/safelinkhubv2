// Détection du mini-navigateur captif et lien d'app Wave, pour le tunnel de
// paiement hébergé (/portal/pay, /portal/paid).

/** Vrai quand on est dans le mini-navigateur d'un portail captif (CNA iOS,
 * WebView de connexion Android) : les checkouts y échouent souvent. */
export function isCaptiveBrowser(userAgent: string): boolean {
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent);
  const iosCaptive = isIOS && (/CaptiveNetworkSupport/i.test(userAgent) || !/Safari/i.test(userAgent));
  const androidCaptive = /Android/i.test(userAgent) && /;\s*wv\)/i.test(userAgent);
  return iosCaptive || androidCaptive;
}

/** Lien qui ouvre l'app Wave directement sur un checkout — ce que fait la
 * page pay.wave.com elle-même (`location.href = 'wave://capture/<url>'`,
 * relevé le 12/10/2026). null si ce n'est pas un checkout Wave. */
export function waveAppHref(checkoutUrl: string): string | null {
  try {
    const u = new URL(checkoutUrl);
    if (u.hostname !== "pay.wave.com") return null;
    return `wave://capture/${checkoutUrl}`;
  } catch {
    return null;
  }
}

/** Vrai si c'est un checkout Wave (pay.wave.com ou qr.pay.wave.com). */
export function isWaveCheckout(checkoutUrl: string): boolean {
  try {
    const h = new URL(checkoutUrl).hostname;
    return h === "pay.wave.com" || h === "qr.pay.wave.com";
  } catch {
    return false;
  }
}

/** Le checkout sur pay.wave.com — la page qui OUVRE l'app Wave (elle fait
 * `location.href = 'wave://capture/<url>'`). Touché à la main, iOS propose
 * « Ouvrir dans Chrome » puis l'app démarre. On force pay.wave.com : l'hôte
 * qr.pay.wave.com affiche une page À SCANNER (un QR), inutile sur le téléphone
 * qui paie lui-même et qui n'ouvre donc jamais l'app. null hors checkout Wave. */
export function wavePayHref(checkoutUrl: string): string | null {
  try {
    const u = new URL(checkoutUrl);
    if (u.hostname !== "pay.wave.com" && u.hostname !== "qr.pay.wave.com") return null;
    u.hostname = "pay.wave.com";
    return u.toString();
  } catch {
    return null;
  }
}
