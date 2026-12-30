import { Star } from "lucide-react";
import SectionIntro from "./SectionIntro";
import TestimonialForm from "./TestimonialForm";
import { getApprovedTestimonials } from "@/lib/testimonials/queries";
import type { Dictionary } from "@/lib/i18n/fr";
import type { Locale } from "@/lib/i18n/config";
import Hologram from "./Hologram";

function Initials({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-slate-deep"
    >
      {initials}
    </span>
  );
}

function Stars({ rating, label }: { rating: number; label: string }) {
  return (
    <span className="flex gap-0.5" aria-label={label}>
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          aria-hidden="true"
          className={`h-3.5 w-3.5 ${i < rating ? "fill-brand-deep text-brand-deep" : "text-line"}`}
        />
      ))}
    </span>
  );
}

export default async function Testimonials({
  dict,
  locale,
}: {
  dict: Dictionary;
  locale: Locale;
}) {
  const t = dict.testimonials;
  const items = await getApprovedTestimonials(9);

  return (
    <section
      id="temoignages"
      aria-label={t.aria}
      className="relative overflow-clip border-b border-line bg-paper pb-16 pt-56 sm:py-24"
    >
      <Hologram model="antennes" tone="jour" className="absolute inset-x-0 top-0 h-60 w-full opacity-70 sm:hidden" />
      <Hologram model="antennes" tone="jour" view={{ zoom: 1.95, yaw: 0.12, shift: [0, 0.2] }} className="absolute inset-x-0 top-0 hidden h-[40rem] w-full opacity-60 sm:block" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <SectionIntro title={t.title} marker={t.marker} lead={t.lead} />

        {items.length > 0 ? (
          <div className="stagger mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <figure
                key={item.id}
                className="reveal lift slate-card flex flex-col justify-between bg-paper p-6 sm:p-7"
              >
                <div>
                  {item.rating ? <Stars rating={item.rating} label={t.ratingLabel(item.rating)} /> : null}
                  <blockquote className="mt-3 text-lg font-semibold leading-snug text-ink">
                    «&nbsp;{item.quote}&nbsp;»
                  </blockquote>
                </div>
                <figcaption className="mt-6 flex items-center gap-3 border-t border-line pt-4">
                  <Initials name={item.name} />
                  <span>
                    <span className="block text-sm font-bold text-ink">{item.name}</span>
                    <span className="block text-xs text-ink-soft">
                      {[item.role, item.company].filter(Boolean).join(" · ") || t.fallbackRole}
                    </span>
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="mt-12 rounded-2xl border border-dashed border-line bg-paper p-8 text-center">
            <p className="text-lg font-semibold text-ink">{t.empty.title}</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">{t.empty.text}</p>
          </div>
        )}

        <div className="mt-10">
          <TestimonialForm t={t.form} locale={locale} />
        </div>
      </div>
    </section>
  );
}
