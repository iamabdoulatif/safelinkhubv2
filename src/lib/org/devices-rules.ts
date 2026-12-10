// Règle « Appareils par code » : le réglage d'un routeur l'emporte sur celui de
// l'organisation. Module pur, partagé par l'écran Forfaits et le serveur.

/** Profil hotspot → appareils par code, pour UN routeur ; « * » = tous ses forfaits. */
export type RouterDevices = Record<string, number>;

/** Valeur effective : forfait du routeur, sinon routeur entier, sinon organisation. */
export function devicesForProfile(
  router: RouterDevices | null | undefined,
  profile: string,
  orgDefault: number,
): number {
  return router?.[profile] ?? router?.["*"] ?? orgDefault;
}
