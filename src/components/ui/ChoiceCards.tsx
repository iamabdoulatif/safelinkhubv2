import type { ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";

export type Choice<T extends string> = {
  value: T;
  title: ReactNode;
  text: ReactNode;
  icon?: LucideIcon;
  /** Prix ou condition : ce qui doit se lire avant de choisir. */
  meta?: ReactNode;
  disabled?: boolean;
};

/** Choix exclusif en cartes : quand chaque option mérite une phrase ou un
 *  prix. Boutons radio natifs, donc flèches du clavier et lecteur d'écran.
 *  Pour deux ou trois mots, prendre plutôt `Segments`. */
export default function ChoiceCards<T extends string>({
  name,
  value,
  onChange,
  options,
  className = "sm:grid-cols-2",
  ...label
}: {
  name: string;
  value: T | null;
  onChange: (value: T) => void;
  options: Choice<T>[];
  className?: string;
} & ({ "aria-label": string } | { "aria-labelledby": string })) {
  return (
    <div role="radiogroup" {...label} className={`grid gap-3 ${className}`}>
      {options.map(({ value: key, title, text, icon: Icon, meta, disabled }) => {
        const on = key === value;
        return (
          <label
            key={key}
            className={`flex min-w-0 gap-3.5 rounded-xl border p-4 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-deep ${
              disabled ? "border-dashed border-line" : on ? "cursor-pointer border-ink bg-clay" : "cursor-pointer border-line bg-paper hover:border-ink"
            }`}
          >
            <input type="radio" name={name} value={key} className="sr-only" disabled={disabled} checked={on} onChange={() => onChange(key)} />
            {Icon && (
              <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg transition-colors ${on ? "bg-slate-deep text-brand" : "bg-clay text-ink-soft"}`}>
                <Icon className="h-5 w-5" />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              <span className="text-base font-semibold text-ink">{title}</span>
              <span className="text-ink-soft">{text}</span>
              {meta && <span className="mt-auto pt-2 font-medium tabular-nums text-ink">{meta}</span>}
            </span>
            {!disabled && (
              <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${on ? "border-slate-deep bg-slate-deep text-brand" : "border-line-strong"}`}>
                {on && <Check className="animate-scale-in h-3.5 w-3.5" strokeWidth={3} />}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
