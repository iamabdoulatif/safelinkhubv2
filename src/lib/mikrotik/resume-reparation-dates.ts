/** Compte rendu de « Réparer les dates », en une phrase par chose réparée. */
export function resumeReparationDates(n: {
  dates: number;
  echecs: number;
  reconstruites: number;
  balayages: number;
  connexions: number;
  ventes: number;
}): string {
  const s = (x: number) => (x > 1 ? "s" : "");
  const faits = [
    n.dates && `${n.dates} date${s(n.dates)} réparée${s(n.dates)}` + (n.reconstruites ? `, dont ${n.reconstruites} recalculée${s(n.reconstruites)} d'après la durée du forfait` : ""),
    n.echecs && `${n.echecs} date${s(n.echecs)} non réparée${s(n.echecs)}, à relancer`,
    n.balayages && `${n.balayages} contrôle${s(n.balayages)} d'expiration remis en service`,
    n.connexions && `${n.connexions} forfait${s(n.connexions)} corrigé${s(n.connexions)} pour les prochains tickets`,
    n.ventes && `${n.ventes} vente${s(n.ventes)} de nouveau visible${s(n.ventes)} dans les rapports`,
  ].filter(Boolean);
  if (faits.length === 0) return "Toutes les dates sont déjà au bon format.";
  return `${faits.join(". ")}.${n.dates ? " Les tickets périmés partiront d'ici 3 minutes." : ""}`;
}
