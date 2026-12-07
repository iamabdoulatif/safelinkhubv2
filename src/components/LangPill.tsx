import Link from "next/link";
import { Languages } from "lucide-react";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { setLocale } from "@/lib/i18n/actions";

/* Sélecteur de langue en pilule : icône traduction + FR / EN, la langue
 * active en moutarde. Les deux langues restent visibles : un toucher suffit. */
const SHELL =
  "inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-line bg-paper p-1 pl-2.5";
const SEG =
  "inline-flex h-8 min-w-10 items-center justify-center rounded-full px-2.5 text-xs font-bold uppercase transition-colors duration-150";
const ON = `${SEG} bg-brand text-slate-deep ring-2 ring-brand-deep`;
const OFF = `${SEG} text-ink-soft hover:bg-clay hover:text-ink`;

function Icon() {
  return <Languages aria-hidden="true" className="mr-0.5 h-4 w-4 text-ink-soft" />;
}

/** Site public : des LIENS, pour que la bascule marche sans JavaScript et
 *  renvoie l'équivalent de la page courante. */
export function LangPillLinks({
  locale,
  label,
  hrefFor,
  onNavigate,
  className = "",
}: {
  locale: Locale;
  label: string;
  hrefFor: (to: Locale) => string;
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={`${SHELL} ${className}`}>
      <Icon />
      {LOCALES.map((l) =>
        l === locale ? (
          <span key={l} aria-current="true" className={ON}>
            {l}
          </span>
        ) : (
          <Link key={l} href={hrefFor(l)} hrefLang={l} lang={l} onClick={onNavigate} className={OFF}>
            {l}
          </Link>
        ),
      )}
    </nav>
  );
}

/** Tableau de bord : la langue est une préférence (cookie posé par action). */
export function LangPillForm({ locale, label, className = "" }: { locale: Locale; label: string; className?: string }) {
  return (
    <form action={setLocale} aria-label={label} className={`${SHELL} ${className}`}>
      <Icon />
      {LOCALES.map((l) =>
        l === locale ? (
          <span key={l} aria-current="true" className={ON}>
            {l}
          </span>
        ) : (
          <button key={l} type="submit" name="locale" value={l} lang={l} className={OFF}>
            {l}
          </button>
        ),
      )}
    </form>
  );
}
