"use client";

import { useState } from "react";
import { sommet, type ColonneVentes } from "@/lib/admin/colonnes-ventes";
import { argent, compte, COULEUR_SERIE, jourCourt, jourLong } from "./format";

/** Marge de droite, réservée aux montants de l'axe. */
const MARGE = "pr-16";

/** « jeudi 3 décembre », ou les bornes quand la colonne regroupe des jours. */
export function nomColonne(c: ColonneVentes) {
  return c.days.length === 1 ? jourLong(c.days[0]) : `du ${jourCourt(c.days[0])} au ${jourCourt(c.days.at(-1)!)}`;
}

/**
 * Les encaissements dans le temps, en colonnes empilées.
 *
 * Ces ventes sont rares et groupées : la courbe d'avant reliait des jours sans
 * vente par des pentes qui n'existaient pas. Une colonne, un jour ; pas de
 * vente, pas de colonne. Au doigt, il n'y a pas de survol : toucher une colonne
 * la détaille au-dessus et filtre le journal.
 */
export default function ColonnesVentes({
  colonnes,
  choix,
  onChoix,
}: {
  colonnes: ColonneVentes[];
  choix: number | null;
  onChoix: (index: number | null) => void;
}) {
  const [survol, setSurvol] = useState<number | null>(null);
  const totaux = colonnes.map((c) => c.vpn + c.autoSetup);
  const max = sommet(Math.max(...totaux));
  const meilleur = totaux.indexOf(Math.max(...totaux));
  const lu = survol ?? choix;
  const c = colonnes[lu ?? meilleur];
  // Cinq repères de date au plus, sinon ils se chevauchent sur téléphone.
  const pas = Math.max(1, Math.ceil(colonnes.length / 5));

  /* Une barre fait 11 px sur téléphone : toucher juste à côté doit suffire. Au
     clavier, seules les vraies colonnes se parcourent. */
  const proche = (i: number) => {
    for (const d of [1, 2]) for (const j of [i - d, i + d]) if (totaux[j] > 0) return j;
    return null;
  };

  return (
    <figure>
      <figcaption className="min-h-[3.25rem] text-[15px] leading-6">
        <span className="block font-semibold first-letter:uppercase">
          {lu === null ? `Plus forte recette : ${nomColonne(c)}` : nomColonne(c)}
        </span>
        <span className="block tabular-nums text-ink-soft">
          {[
            c.autoSetup > 0 && `Auto-Setup ${argent(c.autoSetup)} (${c.autoSetupCount})`,
            c.vpn > 0 && `VPN ${argent(c.vpn)} (${c.vpnCount})`,
          ].filter(Boolean).join(" · ") || "Aucune vente"}
        </span>
      </figcaption>

      <div className="mt-3" onMouseLeave={() => setSurvol(null)}>
        <div className="relative h-44 @3xl:h-56">
          {[1, 0.5].map((g) => (
            <span key={g} aria-hidden="true" className="absolute inset-x-0 border-t border-line" style={{ bottom: `${g * 100}%` }}>
              <span className="absolute right-0 top-0.5 text-xs tabular-nums text-ink-soft">{argent(max * g)}</span>
            </span>
          ))}
          <div className={`absolute inset-0 flex items-end border-b border-ink/40 ${MARGE}`}>
            {colonnes.map((col, i) =>
              totaux[i] === 0 ? (
                <span key={col.days[0]} className="h-full flex-1" onMouseEnter={() => setSurvol(i)} onClick={() => onChoix(proche(i))} />
              ) : (
                <button
                  key={col.days[0]}
                  type="button"
                  aria-pressed={choix === i}
                  aria-label={`${nomColonne(col)} : ${argent(totaux[i])}, ${compte(col.vpnCount + col.autoSetupCount, "vente")}`}
                  onMouseEnter={() => setSurvol(i)}
                  onFocus={() => setSurvol(i)}
                  onBlur={() => setSurvol(null)}
                  onClick={() => onChoix(choix === i ? null : i)}
                  className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 px-px transition-opacity focus-visible:outline-offset-0 ${
                    choix !== null && choix !== i ? "opacity-35 hover:opacity-70" : ""
                  }`}
                >
                  {([["auto_setup", col.autoSetup], ["vpn", col.vpn]] as const).map(([serie, montant]) =>
                    montant > 0 ? (
                      <span
                        key={serie}
                        className="w-full max-w-6 shrink-0 first:rounded-t-[3px]"
                        style={{ height: `max(3px, ${(montant / max) * 100}%)`, background: COULEUR_SERIE[serie] }}
                      />
                    ) : null,
                  )}
                </button>
              ),
            )}
          </div>
        </div>
        <div aria-hidden="true" className={`mt-1.5 flex text-xs tabular-nums text-ink-soft ${MARGE}`}>
          {colonnes.map((col, i) => (
            <span key={col.days[0]} className="relative h-4 flex-1">
              {i % pas === 0 && i + pas / 2 <= colonnes.length && (
                <span className={`absolute top-0 whitespace-nowrap ${i === 0 ? "left-0" : "left-1/2 -translate-x-1/2"}`}>
                  {jourCourt(col.days[0])}
                </span>
              )}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}
