import type { AccesKind } from "@/lib/mikrotik/router-access";
import type { RouterFixKind } from "@/lib/mikrotik/router-fixes";

/**
 * Ce que l'agent pose sous sa réponse : un accès à afficher, un correctif à
 * appliquer. La carte ne porte que des noms ; le secret et l'action sont
 * demandés au serveur au moment du clic, avec les droits de l'utilisateur.
 */
export type AgentCard = { routerId: string; routeur: string } & (
  | { type: "acces"; acces: AccesKind; ouvert: boolean }
  | { type: "correctif"; correctif: RouterFixKind }
);
