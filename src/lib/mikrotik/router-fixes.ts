import type { AuditFixKind } from "./router-audit";

/**
 * Les correctifs en un clic : leur nom et ce qu'ils coûtent aux clients
 * connectés. Une seule liste pour l'onglet Santé et pour l'agent.
 */
export type RouterFixKind = NonNullable<AuditFixKind> | "hotspot-relance" | "tickets-mac" | "tickets-expires" | "redemarrage";

export const ROUTER_FIXES: Record<RouterFixKind, { label: string; effet: string }> = {
  wifi: { label: "Optimiser le WiFi", effet: "Le Wi-Fi se coupe quelques secondes." },
  "wifi-dfs": { label: "Corriger le canal WiFi (DFS)", effet: "La radio 5 GHz redémarre, quelques secondes." },
  throughput: { label: "Optimiser le débit", effet: "Sans coupure." },
  cap: { label: "Plafonner à 450 Mbps", effet: "Sans coupure ; partage le débit entre les clients." },
  mikhmon: { label: "Déplacer sur la flash", effet: "MikHmon indisponible 1 à 3 minutes, le Wi-Fi continue." },
  "mikhmon-session": { label: "Reconfigurer la session", effet: "Sans coupure pour les clients." },
  "mikhmon-access": { label: "Rediriger l'accès distant", effet: "Sans coupure." },
  "mikhmon-start": { label: "Démarrer MikHmon", effet: "Sans coupure pour les clients." },
  "rb-firmware": { label: "Mettre à niveau le firmware", effet: "S'applique au prochain redémarrage du routeur." },
  "api-policy": { label: "Corriger les droits MikHmon", effet: "Sans coupure. Le compte admin du routeur peut être demandé." },
  "mikhmon-api-access": { label: "Autoriser MikHmon sur l’API", effet: "Sans coupure." },
  "ticket-expiry": { label: "Réparer les dates d’expiration", effet: "Les tickets réellement périmés seront ensuite retirés." },
  "expiry-sweep": { label: "Remettre le balayage en service", effet: "Les tickets périmés seront retirés." },
  "services-cleanup": { label: "Éteindre les services superflus", effet: "Sans coupure ; WinBox et l'API restent ouverts." },
  "portal-tls": { label: "Remettre le portail en HTTP", effet: "Sans coupure ; WinBox reste ouvert." },
  "walled-garden": { label: "Réinstaller le walled-garden", effet: "Sans coupure pour les clients connectés." },
  "hotspot-relance": { label: "Relancer le hotspot", effet: "Les clients sont déconnectés quelques secondes et reviennent seuls." },
  "tickets-mac": { label: "Délier les tickets", effet: "Sans coupure ; chaque code pourra changer de téléphone." },
  "tickets-expires": { label: "Supprimer les tickets expirés", effet: "Un client dont le ticket est encore valable n'est pas coupé. Tickets en stock et historique des ventes conservés." },
  menage: { label: "Installer le ménage de nuit", effet: "Sans coupure. Tickets en stock, en cours et historique des ventes conservés." },
  nat: { label: "Réparer le NAT", effet: "Sans coupure. Redonne internet aux clients et retire les règles en double." },
  heure: { label: "Mettre le routeur à l’heure", effet: "Sans coupure. Si l’heure était fausse, les tickets en cours peuvent finir plus tôt ou plus tard." },
  "pays-wifi": { label: "Régler le pays du Wi-Fi", effet: "Le Wi-Fi se coupe jusqu’à une minute." },
  redemarrage: { label: "Redémarrer le routeur", effet: "Wi-Fi coupé 2 à 5 minutes pour tous les clients. Libère la mémoire." },
};

export const isRouterFix = (value: unknown): value is RouterFixKind =>
  typeof value === "string" && Object.hasOwn(ROUTER_FIXES, value);
