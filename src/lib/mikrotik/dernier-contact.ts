/**
 * Quand un routeur a répondu pour la dernière fois. `lastSyncAt` date le dernier
 * ESSAI, réussi ou non (l'ordre de sonde en dépend) : un routeur éteint depuis
 * treize jours s'affichait « il y a 17 min ». Hors ligne, le vrai repère est le
 * début de la coupure. `null` : jamais vu en ligne, ou coupé avant ce suivi.
 */
export function dernierContact(r: { status: string; lastSyncAt: Date | null; offlineAlertedAt: Date | null }): Date | null {
  return r.status === "offline" ? r.offlineAlertedAt : r.lastSyncAt;
}
