/**
 * Couverture du parc : UNE ligne par routeur, sauvegardé ou non.
 *
 * L'écran listait les sauvegardes ; un routeur jamais capturé n'y figurait
 * donc pas, et rien ne disait qu'il manquait — on le découvrait le jour de la
 * panne. Fonctions pures, séparées du rendu, parce que c'est ici que se décide
 * ce que l'exploitant croit protégé.
 */
export type Backup = {
  id: string;
  routerId: string | null;
  routerName: string;
  model: string | null;
  rosVersion: string | null;
  trigger: string;
  sizeBytes: number;
  counts: Record<string, number>;
  createdAt: string;
  orphan: boolean;
};
export type RouterOption = { id: string; name: string; status: string; model: string | null };

/** fresh : copie récente · late : trop vieille · none : aucune · retired : routeur supprimé ou remplacé. */
export type CoverageState = "fresh" | "late" | "none" | "retired";

export type FleetRow = {
  key: string;
  routerId: string | null;
  name: string;
  model: string | null;
  rosVersion: string | null;
  online: boolean;
  state: CoverageState;
  /** De la plus récente à la plus ancienne. */
  copies: Backup[];
};

/** La capture passe chaque nuit : au-delà de 36 h, une nuit a été manquée. */
export const FRESH_HOURS = 36;

export function buildFleet(backups: Backup[], routers: RouterOption[], now: Date): FleetRow[] {
  const recentFirst = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const limit = now.getTime() - FRESH_HOURS * 3_600_000;

  const rows: FleetRow[] = [];
  for (const router of routers) {
    const copies = recentFirst.filter((b) => b.routerId === router.id);
    const last = copies[0];
    // Pas encore installé, ou déjà remplacé : sans copie, il n'y a rien à protéger.
    const inactive = ["pending", "installing", "replaced"].includes(router.status);
    if (!last && inactive) continue;
    rows.push({
      key: router.id,
      routerId: router.id,
      name: router.name,
      model: router.model ?? last?.model ?? null,
      rosVersion: last?.rosVersion ?? null,
      online: router.status === "online",
      state:
        router.status === "replaced" ? "retired"
        : !last ? "none"
        : new Date(last.createdAt).getTime() >= limit ? "fresh"
        : "late",
      copies,
    });
  }

  // Un routeur supprimé laisse ses copies sans identifiant : c'est par le NOM
  // qu'on les sépare, sinon deux routeurs disparus partageaient la même ligne.
  for (const name of new Set(recentFirst.filter((b) => b.orphan).map((b) => b.routerName))) {
    const copies = recentFirst.filter((b) => b.orphan && b.routerName === name);
    rows.push({
      key: `supprime:${name}`,
      routerId: null,
      name,
      model: copies[0].model,
      rosVersion: copies[0].rosVersion,
      online: false,
      state: "retired",
      copies,
    });
  }

  const rank: Record<CoverageState, number> = { none: 0, late: 1, fresh: 2, retired: 3 };
  return rows.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name, "fr", { numeric: true }));
}

// Même horloge que la capture de 02:30 : l'heure affichée ne dépend ni du
// serveur ni du navigateur (et ne change donc pas à l'hydratation).
const ZONE = "Africa/Abidjan";
const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, day: "numeric", month: "short" });
const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
const cle = new Intl.DateTimeFormat("fr-CA", { timeZone: ZONE });

/** « aujourd'hui à 02:54 », « hier à 02:50 », « 21 déc. à 02:51 ». */
export function copyDate(iso: string, now: Date): string {
  const date = new Date(iso);
  const veille = new Date(now.getTime() - 86_400_000);
  const quand =
    cle.format(date) === cle.format(now) ? "aujourd’hui"
    : cle.format(date) === cle.format(veille) ? "hier"
    : jour.format(date);
  return `${quand} à ${heure.format(date)}`;
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1048576).toFixed(1).replace(".", ",")} Mo`;
}

const nf = new Intl.NumberFormat("fr-FR");
export const plural = (n: number, word: string) => `${nf.format(n)}\u00a0${word}${n > 1 ? "s" : ""}`;

/** « hAP ax^2 » et « 7.23.1 (stable) » sont l'écriture de RouterOS, pas la nôtre. */
export function hardwareLabel(model: string | null, rosVersion: string | null): string {
  const nom = model?.replace("^2", "²").replace("^3", "³");
  const version = rosVersion?.replace(/\s*\(.*\)$/, "");
  return [nom, version && `RouterOS ${version}`].filter(Boolean).join(" · ") || "Modèle inconnu";
}
