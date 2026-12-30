import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Dictionary } from "@/lib/i18n/fr";
import Hologram from "./Hologram";
import Words from "./Words";
import { type Locale, localeHref } from "@/lib/i18n/config";

/* Appel final — grande carte vert profond, motif de clôture. Le lime est
 * réservé au bouton principal (texte anthracite dessus : le blanc ne tiendrait
 * pas le contraste sur #D5F43B). */
export default function FinalCta({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  return (
    <section aria-label={dict.finalCta.aria} className="bg-paper px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <div className="reveal mots reveal-scale relative overflow-hidden rounded-3xl bg-slate-deep px-6 pb-14 pt-56 text-center sm:px-12 sm:py-24">
          <Hologram model="villages" tone="nuit" view={{ zoom: 1.05 }} className="absolute inset-x-0 top-0 h-64 w-full sm:hidden" />
          <Hologram model="villages" tone="nuit" view={{ zoom: 2.1, pitch: 0.42 }} className="absolute inset-0 hidden h-full w-full opacity-80 [mask-image:radial-gradient(ellipse_38%_62%_at_50%_50%,transparent_55%,#000_100%)] sm:block" />
          <div className="relative">
          <h2 className="lp-h2 mx-auto max-w-3xl text-white">
            <Words text={dict.finalCta.title} />
          </h2>
          <p className="suite lp-lead mx-auto mt-5 max-w-xl text-slate-deep-soft">
            {dict.finalCta.lead}
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href={localeHref("/auth/register", locale)} className="inline-flex items-center justify-center gap-2 slate-btn slate-btn-primary px-7 py-3.5 text-base">
              {dict.finalCta.primary}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link
              href={localeHref("/contact", locale)}
              className="inline-flex items-center justify-center gap-2 slate-btn border border-slate-deep-soft/50 bg-transparent px-7 py-3.5 text-base text-white hover:bg-white/10"
            >
              {dict.finalCta.secondary}
            </Link>
          </div>
          </div>
        </div>
      </div>
    </section>
  );
}
