import { Plus } from "lucide-react";
import SectionIntro from "./SectionIntro";
import type { Dictionary } from "@/lib/i18n/fr";
import { HologramBackdrop } from "./Hologram";

/* FAQ en grille de deux colonnes — le motif Slate. Chaque question est un
 * <details> natif : ouverture au clavier, aucun JavaScript, aucune animation. */
export default function FaqSection({ dict }: { dict: Dictionary }) {
  return (
    <section id="faq" aria-label={dict.faq.aria} className="sur-holo relative overflow-clip border-b border-line bg-paper py-20 sm:py-24">
      <HologramBackdrop model="routeur" tone="jour" view={{ zoom: 1.25 }} className="opacity-65" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <SectionIntro
          title={dict.faq.title}
          lead={dict.faq.lead}
        />
        <div className="stagger mt-12 grid grid-cols-1 gap-4 md:grid-cols-2">
          {dict.content.faqs.map((f) => (
            <details key={f.q} className="reveal slate-card group bg-paper p-5 sm:p-6">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-semibold leading-6 text-ink">
                {f.q}
                <Plus
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft group-open:rotate-45"
                />
              </summary>
              <p className="mt-3 lp-text text-ink-soft">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
