"use client";

import { Search } from "lucide-react";
import { BADGE_TONES, type BadgeTone } from "./Badge";

/** Champ de recherche d'une liste. `label` est lu, `placeholder` est vu. */
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
      />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="field h-11 pl-10"
      />
    </div>
  );
}

export type Segment<T extends string> = {
  value: T;
  label: string;
  count?: number;
  /** Voyant devant le libellé, montré seulement s'il reste quelque chose. */
  tone?: BadgeTone;
};

/**
 * Filtres exclusifs, chacun avec son nombre. Remplace les rangées de grands
 * chiffres : le nombre se lit là où on le touche.
 */
export function Segments<T extends string>({
  label,
  value,
  onChange,
  options,
  fill = false,
  className = "",
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Segment<T>[];
  /** Se partage la largeur sur téléphone (trois choix courts au plus). */
  fill?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`seg ${fill ? "max-md:flex" : ""} ${className}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`seg-item ${fill ? "max-md:flex-1 max-md:justify-center" : ""}`}
        >
          {option.tone && (option.count ?? 0) > 0 && (
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${BADGE_TONES[option.tone]}`} />
          )}
          {option.label}
          {option.count !== undefined && <span className="seg-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
