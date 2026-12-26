/**
 * Données de la page Ventes (« la grille ») : zones, forfaits ou caisses en
 * lignes, période en colonnes. Fonctions PURES — c'est de l'argent, elles se
 * vérifient sans base. Tout ce qui dépend d'une date est mis en forme ICI, côté
 * serveur : recalculé dans le navigateur, un exploitant en Europe verrait ses
 * ventes changer de jour.
 */
import { toParam } from "@/lib/dashboard/range";
import type { AdminDictionary } from "@/lib/i18n/admin";
import type { PaidSale, SalesZone } from "./paid-orders";

type Periode = { from: Date; to: Date };

const jour = (d: Date, decalage = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + decalage);
const finDe = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const nbJours = ({ from, to }: Periode) => Math.round((jour(to).getTime() - jour(from).getTime()) / 86_400_000) + 1;

/**
 * Début de chaque colonne : un jour jusqu'à un mois, une semaine jusqu'à
 * quatre, un mois au-delà. Sur une longue période, les colonnes se limitent
 * aux dates qui portent des ventes (?from=0001-01-01 en ferait des milliers).
 */
export function colonnes(periode: Periode, dates: readonly Date[]): { unite: "day" | "week" | "month"; debuts: Date[] } {
  let { from, to } = periode;
  const n = nbJours(periode);
  const unite = n <= 31 ? "day" : n <= 120 ? "week" : "month";
  if (unite === "month" && dates.length) {
    const t = dates.map((d) => d.getTime());
    from = new Date(Math.min(...t));
    to = new Date(Math.max(...t));
  }
  const debuts: Date[] = [];
  for (let d = unite === "month" ? new Date(from.getFullYear(), from.getMonth(), 1) : jour(from); d <= to; ) {
    debuts.push(d);
    d = unite === "month" ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : jour(d, unite === "week" ? 7 : 1);
  }
  return { unite, debuts };
}

/** Période à comparer : les mêmes jours du mois d'avant, sinon autant de jours juste avant. */
export function periodePrecedente(periode: Periode): Periode {
  const { from, to } = periode;
  const an = from.getFullYear();
  const mois = from.getMonth();
  if (from.getDate() === 1 && to.getMonth() === mois && to.getFullYear() === an) {
    const dernierAvant = new Date(an, mois, 0).getDate();
    const moisEntier = to.getDate() === new Date(an, mois + 1, 0).getDate();
    const fin = moisEntier ? dernierAvant : Math.min(to.getDate(), dernierAvant);
    return { from: new Date(an, mois - 1, 1), to: finDe(new Date(an, mois - 1, fin)) };
  }
  return { from: jour(from, -nbJours(periode)), to: finDe(jour(from, -1)) };
}

export type VueVentes = ReturnType<typeof vueVentes>;

export function vueVentes({
  sales,
  zones,
  range,
  previousCents,
  conversion,
  gateway,
  locale,
  t,
  now,
}: {
  sales: PaidSale[];
  zones: SalesZone[];
  range: Periode;
  /** Encaissé sur la période précédente. */
  previousCents: number;
  conversion: { attempted: number; paid: number };
  /** Nom de la caisse filtrée (?gw=), ou null. */
  gateway: string | null;
  locale: string;
  t: AdminDictionary["finance"]["sales"];
  now: Date;
}) {
  const fmt = (o: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat(locale, o);
    return (d: Date) => f.format(d);
  };
  const { unite, debuts } = colonnes(range, sales.map((s) => s.createdAt));
  const court = unite === "month" ? fmt({ month: "short" }) : fmt({ day: "numeric", month: "short" });
  const semaine = fmt({ weekday: "short" });
  const long = unite === "month" ? fmt({ month: "long", year: "numeric" }) : fmt({ weekday: "long", day: "numeric", month: "long" });
  const quand = fmt({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const jourMois = fmt({ day: "numeric", month: "long" });
  const jourMoisAn = fmt({ day: "numeric", month: "long", year: "numeric" });
  const jourLong = (d: Date) => (d.getFullYear() === now.getFullYear() ? jourMois : jourMoisAn)(d);
  const majuscule = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);

  const vendeuses = new Set(sales.map((s) => s.routerId));
  // Sous un filtre de caisse, « cette zone n'a rien vendu » serait faux.
  const muettes = gateway
    ? []
    : zones
        .filter((z) => !vendeuses.has(z.id))
        .sort((a, b) => (b.lastSale?.getTime() ?? 0) - (a.lastSale?.getTime() ?? 0) || a.name.localeCompare(b.name));
  const total = sales.reduce((s, v) => s + v.priceCents, 0);
  const avant = periodePrecedente(range);

  return {
    title: !sales.length
      ? t.emptyPeriod
      : gateway
        ? `${gateway} : ${t.salesCount(sales.length)}`
        : t.headline(vendeuses.size, muettes.length, sales.length),
    text: sales.length
      ? [
          t.collected(t.money(total), t.period(range.from, range.to, now), t.money(previousCents), t.period(avant.from, avant.to, now)),
          // Le taux se compte toutes caisses confondues.
          !gateway && conversion.attempted ? t.buyers(conversion.paid, conversion.attempted) : "",
        ]
          .filter(Boolean)
          .join(" ")
      : t.emptyPeriodHint,
    period: majuscule(t.period(range.from, range.to, now)),
    byDay: unite === "day",
    columns: debuts.map((d) => ({
      weekday: unite === "day" ? semaine(d) : "",
      label: unite === "day" ? String(d.getDate()) : court(d),
      name: unite === "week" ? t.weekOf(jourMois(d)) : majuscule(long(d)),
    })),
    sales: sales.map((s) => ({
      ...s,
      when: quand(s.createdAt),
      dayKey: toParam(s.createdAt),
      dayLabel: jourMoisAn(s.createdAt),
      col: Math.max(0, debuts.findLastIndex((d) => d <= s.createdAt)),
    })),
    silent: muettes.map((z) => ({
      id: z.id,
      name: z.name,
      note: [z.lastSale ? t.lastSaleOn(jourLong(z.lastSale)) : t.neverSold, z.status === "online" ? "" : t.routerOffline]
        .filter(Boolean)
        .join(", "),
    })),
  };
}
