import type { ReactNode } from "react";
import { Check } from "lucide-react";

export const STEPS = ["Besoin", "Routeur", "Sauvegarde", "Réglages", "Vérification", "Avant et après", "Accord", "Résultat"] as const;

/** Où l'on en est : colonne sur ordinateur, barre sur téléphone. Les étapes faites se rouvrent. */
export function StepRail({ step, locked, onGo }: { step: number; locked: boolean; onGo: (step: number) => void }) {
  return (
    <>
      <div className="lg:hidden">
        <p className="text-sm text-ink-soft">
          Étape {step + 1} sur {STEPS.length} : <span className="font-semibold text-ink">{STEPS[step]}</span>
        </p>
        <span aria-hidden="true" className="mt-2 flex gap-1">
          {STEPS.map((name, i) => (
            <span key={name} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-slate-deep" : i === step ? "bg-brand" : "bg-line"}`} />
          ))}
        </span>
      </div>
      <nav aria-label="Étapes de la configuration" className="hidden lg:block">
        <ol className="sticky top-4 space-y-1">
          {STEPS.map((name, i) => {
            const done = i < step;
            return (
              <li key={name}>
                <button
                  type="button"
                  disabled={!done || locked}
                  aria-current={i === step ? "step" : undefined}
                  onClick={() => onGo(i)}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm transition-colors enabled:hover:bg-clay ${i === step ? "bg-clay font-semibold text-ink" : done ? "text-ink" : "text-ink-soft"}`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${done ? "bg-slate-deep text-white" : i === step ? "bg-brand text-slate-deep" : "border border-line-strong text-ink-soft"}`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  {name}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}

export function StepTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-6">
      <h2 id="etape-titre" tabIndex={-1} className="text-xl font-semibold tracking-tight text-ink outline-none">{title}</h2>
      {children && <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">{children}</p>}
    </header>
  );
}
