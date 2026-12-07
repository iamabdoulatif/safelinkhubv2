// Reprise du paiement HORS de la fenêtre Wi-Fi Android.
//
// La fenêtre Wi-Fi Android n'ouvre aucune app ; son bouton « Continuer quand
// même dans le navigateur » ouvre Chrome sur la sonde
// http://connectivitycheck.gstatic.com/generate_204 (vidéo du 07/12/2026).
// Dans la voie de paiement, le routeur renvoie ce HTTP vers le VPS par le
// tunnel (payment-lane.ts → nginx 10.66.0.1:18080 → 302 /portal/resume?t=<IP
// tunnel du routeur>). Ici : routeur → commande en cours → page de paiement,
// d'où Chrome ouvre l'app Wave/opérateur comme sur iPhone.

/** IP tunnel plausible (wg 10.66.0.0/24 ou OpenVPN 10.67.0.0/24), sinon null. */
export function tunnelIpParam(v: unknown): string | null {
  return typeof v === "string" && /^10\.6[67]\.\d{1,3}\.\d{1,3}$/.test(v) ? v : null;
}

/** Commandes candidates (récentes d'abord) → la plus récente par appareil. */
export function latestPerMac<T extends { mac: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.mac) ? false : (seen.add(r.mac), true)));
}

/** « 0709100552 » → « •••• 52 » (choix entre plusieurs clients du même routeur). */
export function maskPhone(phone: string): string {
  return `•••• ${phone.replace(/\D/g, "").slice(-2)}`;
}
