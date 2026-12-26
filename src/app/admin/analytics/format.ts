/* Couleurs de série : UNE définition, lue par les colonnes, leur légende et le
   journal. Elles vivaient en double, et la légende désignait la mauvaise série. */
export const COULEUR_SERIE = { vpn: "var(--chart-1)", auto_setup: "var(--chart-2)" } as const;

/* Pas de toLocaleString pour les nombres : le serveur et le navigateur
   n'écrivent pas tous l'espace des milliers pareil, et React le signale. */
export const nombre = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, "\u202f");
export const argent = (n: number) => `${nombre(n)}\u00a0F`;
export const compte = (n: number, mot: string) => `${nombre(n)} ${mot}${n > 1 ? "s" : ""}`;
export const pourcent = (n: number) => `${String(Math.round(n))}\u00a0%`;

const jour = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
export const jourCourt = (day: string) => jour(day, { day: "numeric", month: "short" });
export const jourLong = (day: string) => jour(day, { weekday: "long", day: "numeric", month: "long" });
export const dateHeure = (iso: string | Date) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso));
