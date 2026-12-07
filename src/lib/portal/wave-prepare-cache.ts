// Lien de paiement préparé AVANT le tap (wave-prepare), réutilisé pour un même
// téléphone / routeur / forfait / moyen pendant quelques minutes. Sans lui,
// CHAQUE ouverture de la page captive créait une transaction chez la passerelle
// (SasPay : des colonnes de faux « En attente » puis « Échoué », 06/12/2026).
//
// ponytail: mémoire du processus (un seul conteneur slh-app) — perdue au
// redéploiement, ce qui ne coûte qu'une préparation de plus ; passer en base si
// l'app tourne un jour sur plusieurs instances.

export type PreparedPayment = {
  orderId: string;
  checkoutUrl: string | null;
  fallbackUrl: string | null;
  action: { kind: string; url?: string; instructions?: string } | null;
};

/** Court : au-delà, la session Wave côté passerelle peut avoir expiré. */
export const PREPARED_TTL_MS = 5 * 60 * 1000;

const cache = new Map<string, PreparedPayment & { at: number }>();

export function preparedKey(parts: {
  orgId: string;
  routerId: string;
  mac: string;
  packageId: string | null;
  priceCents: number | null;
  method: string;
}): string {
  return [parts.orgId, parts.routerId, parts.mac.toUpperCase(), parts.packageId ?? "", parts.priceCents ?? "", parts.method].join("|");
}

export function getPrepared(key: string, now = Date.now()): PreparedPayment | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (now - hit.at > PREPARED_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit;
}

export function setPrepared(key: string, value: PreparedPayment, now = Date.now()): void {
  // Purge des entrées périmées : la Map ne grossit pas sans fin.
  for (const [k, v] of cache) if (now - v.at > PREPARED_TTL_MS) cache.delete(k);
  cache.set(key, { ...value, at: now });
}

export function forgetPrepared(key: string): void {
  cache.delete(key);
}
