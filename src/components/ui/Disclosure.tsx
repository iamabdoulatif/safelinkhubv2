import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Bloc replié : un outil dont on se sert de temps en temps, nommé par ce
 *  qu'il fait. `<details>` natif, donc clavier et recherche dans la page. */
export default function Disclosure({
  title,
  hint,
  className = "",
  children,
}: {
  title: string;
  hint: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details className={`group overflow-hidden rounded-xl border border-line bg-paper ${className}`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 px-4 py-3 hover:bg-clay focus-visible:-outline-offset-2 md:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">{title}</span>
          <span className="block text-[13px] leading-5 text-ink-soft">{hint}</span>
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-ink-soft transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-line p-4 md:p-5">{children}</div>
    </details>
  );
}
