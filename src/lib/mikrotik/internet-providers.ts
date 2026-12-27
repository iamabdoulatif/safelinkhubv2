import type { LinkType } from "./link-usage";

/** Le fournisseur dont le câble arrive sur le MikroTik, et le type de lien
 *  qu'il implique pour le suivi de consommation (voir link-usage.ts). */
export const INTERNET_PROVIDERS = [
  { id: "canalbox", name: "Canalbox", kind: "fibre", linkType: "fibre" },
  { id: "moov", name: "Moov Africa Fibre", kind: "fibre", linkType: "fibre" },
  { id: "mtn", name: "MTN Fibre", kind: "fibre", linkType: "fibre" },
  { id: "orange", name: "Orange Côte d'Ivoire Fibre", kind: "fibre", linkType: "fibre" },
  { id: "starlink", name: "Starlink", kind: "satellite", linkType: "starlink" },
  { id: "amazon_leo", name: "Amazon Leo", kind: "satellite", linkType: "autre" },
  // Sans elle, un site en 4G ou chez un autre opérateur ne pourrait plus lancer l'installation.
  { id: "autre", name: "Autre connexion", kind: "autre", linkType: "autre" },
] as const satisfies readonly { id: string; name: string; kind: "fibre" | "satellite" | "autre"; linkType: LinkType }[];

export type InternetProvider = (typeof INTERNET_PROVIDERS)[number];
export type InternetProviderId = InternetProvider["id"];

/** Valeur venue du navigateur ou de la base : inconnue = `undefined`. */
export const internetProvider = (id: unknown): InternetProvider | undefined => INTERNET_PROVIDERS.find((p) => p.id === id);
