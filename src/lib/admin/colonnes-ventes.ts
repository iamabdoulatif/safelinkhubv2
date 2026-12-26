import type { PlatformDailyPoint } from "./platform-analytics";

export type ColonneVentes = {
  /** Jours couverts, au format AAAA-MM-JJ : le journal se filtre dessus. */
  days: string[];
  vpn: number;
  autoSetup: number;
  vpnCount: number;
  autoSetupCount: number;
};

/** Au-delà, une colonne par jour ne se touche plus du doigt. */
const MAX_JOURS = 45;
const MAX_SEMAINES = 26 * 7;

/** Une colonne par jour, puis par semaine (lundi), puis par mois. */
export function colonnesVentes(daily: PlatformDailyPoint[]): ColonneVentes[] {
  const cle = (day: string) => {
    if (daily.length <= MAX_JOURS) return day;
    if (daily.length > MAX_SEMAINES) return day.slice(0, 7);
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  const colonnes = new Map<string, ColonneVentes>();
  for (const p of daily) {
    const k = cle(p.day);
    const c = colonnes.get(k) ?? { days: [], vpn: 0, autoSetup: 0, vpnCount: 0, autoSetupCount: 0 };
    c.days.push(p.day);
    c.vpn += p.vpnAmountFcfa;
    c.autoSetup += p.autoSetupAmountFcfa;
    c.vpnCount += p.vpnCount;
    c.autoSetupCount += p.autoSetupCount;
    colonnes.set(k, c);
  }
  return [...colonnes.values()];
}

/** Sommet de l'axe : 1, 2, 3 ou 5 fois une puissance de dix, sans grand vide. */
export function sommet(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 3, 4, 5, 6, 8, 10].find((m) => m * p >= max) ?? 10) * p;
}
