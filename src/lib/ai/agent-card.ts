import type { AccesKind } from "@/lib/mikrotik/router-access";
import type { RouterFixKind } from "@/lib/mikrotik/router-fixes";
import type { ZoneRevenue } from "@/lib/sales/zone-revenue";
import type { Source } from "./internet";

/** Une carte posée sur un routeur : elle ne porte que des noms ; le secret et
    l'action sont demandés au serveur au moment du clic, avec les droits de
    l'utilisateur. */
export type RouterCard = { routerId: string; routeur: string } & (
  | { type: "acces"; acces: AccesKind; ouvert: boolean }
  /** `seul` : le seul routeur du compte, donc celui qu'on veut dire sans le nommer. */
  | { type: "correctif"; correctif: RouterFixKind; seul?: boolean }
);
/** Le point des revenus : les chiffres vont droit de la base à l'écran, le modèle ne les recopie pas. */
export type RevenueCard = {
  type: "revenus";
  du: string;
  au: string;
  zones: ZoneRevenue[];
  /** Zones dont le journal MikHmon n'est pas à jour (hors ligne, jamais lu) : total sous-estimé. */
  incompletes: string[];
};

/** Des cases du formulaire ouvert à l'écran : la page les remplit elle-même, l'utilisateur valide. */
export type FormCard = {
  type: "remplissage";
  valeurs: { champ: string; valeur: string }[];
  /** Ajouté par le navigateur, une fois les cases remplies (ou refusées par la page). */
  bilan?: { libelle: string; valeur: string; erreur?: string }[];
};

/** Pages consultées sur internet : l'utilisateur peut vérifier. */
export type SourcesCard = { type: "sources"; sources: Source[] };

/** Un bouton de la plateforme à montrer, jamais actionné. `page` : il est ailleurs, il faut d'abord y aller. */
export type ShowCard = { type: "montrer"; bouton: string; page?: string };

/** Ce que l'agent pose sous sa réponse. */
export type AgentCard = RouterCard | RevenueCard | FormCard | SourcesCard | ShowCard;
