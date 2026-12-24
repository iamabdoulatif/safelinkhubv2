import ServicePageShell from "./ServicePageShell";
import { getDictionary } from "@/lib/i18n/dictionaries";

/** Date de dernière mise à jour des textes légaux (à changer à chaque révision). */
export const LEGAL_UPDATED = "24 décembre 2026";

/** Gabarit commun des pages légales (/legal/*) : coquille publique + typographie de lecture. */
export default async function LegalPage({
  eyebrow,
  heading,
  lead,
  children,
}: {
  eyebrow: string;
  heading: string;
  lead: string;
  children: React.ReactNode;
}) {
  const dict = await getDictionary("fr");
  return (
    <ServicePageShell
      dict={dict}
      locale="fr"
      eyebrow={eyebrow}
      heading={heading}
      lead={lead}
      ctaLabel="Une question ? Contactez-nous"
      ctaHref="/contact"
    >
      <p className="mt-3 text-xs text-ink-soft">Dernière mise à jour : {LEGAL_UPDATED}</p>
      <div className="mt-10 max-w-3xl space-y-8 text-[15px] leading-7 text-ink [&_a]:underline [&_a]:underline-offset-2 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_h2]:tracking-tight [&_li]:ml-5 [&_li]:list-disc [&_p+p]:mt-3 [&_ul]:mt-2 [&_ul]:space-y-1">
        {children}
      </div>
    </ServicePageShell>
  );
}
