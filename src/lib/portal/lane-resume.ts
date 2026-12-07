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

/** Commandes candidates (récentes d'abord) → la plus récente par client
 * (numéro) : un même client essaie souvent depuis plusieurs MAC (vidéo du
 * 07/12 : trois « •••• 52 » à choisir). */
export function latestPerPhone<T extends { phone: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.phone) ? false : (seen.add(r.phone), true)));
}

/** « 0709100552 » → « •••• 52 » (choix entre plusieurs clients du même routeur). */
export function maskPhone(phone: string): string {
  return `•••• ${phone.replace(/\D/g, "").slice(-2)}`;
}

// Lien Wave préparé quand la voie s'ouvre (wave-prepare, fenêtre captive) :
// la reprise y renvoie Chrome DIRECTEMENT — la redirection suit l'intent de
// la fenêtre Wi-Fi, Chrome confie alors qr.pay.wave.com à l'app Wave.
// Sur globalThis : Next empaquette chaque route à part, une Map de module
// n'était PAS partagée entre wave-prepare et /portal/resume (vidéo du 07/12).
// ponytail: mémoire du processus (un seul conteneur) ; perdue au
// redéploiement → repli sur la commande en base (/portal/pay).
export type LaneNote = { mac: string; phone: string; link: string; at: number };

/** Durée de la voie de paiement (session pay-<mac> de 10 min). */
export const LANE_NOTE_TTL_MS = 10 * 60 * 1000;

const g = globalThis as { __slhLaneNotes?: Map<string, LaneNote[]> };
const notes = (g.__slhLaneNotes ??= new Map<string, LaneNote[]>());

export function noteLane(routerId: string, note: Omit<LaneNote, "at">, now = Date.now()): void {
  const kept = (notes.get(routerId) ?? []).filter((n) => n.phone !== note.phone && now - n.at <= LANE_NOTE_TTL_MS);
  notes.set(routerId, [{ ...note, at: now }, ...kept]);
}

/** Voies encore ouvertes sur ce routeur, la plus récente d'abord, une par client. */
export function laneNotes(routerId: string, now = Date.now()): LaneNote[] {
  return (notes.get(routerId) ?? []).filter((n) => now - n.at <= LANE_NOTE_TTL_MS);
}
