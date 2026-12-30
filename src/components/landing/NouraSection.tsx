import Image from "next/image";
import { Check } from "lucide-react";
import Words from "./Words";
import type { Dictionary } from "@/lib/i18n/fr";

/* Noura, telle qu'elle existe : au portail (tickets) et dans la console
 * (dépannage). Aucune promesse au-delà — elle ne surveille rien d'elle-même et
 * n'agit pas sans accord (src/lib/ai/saas-agent.ts). */
export default function NouraSection({ dict }: { dict: Dictionary }) {
  const t = dict.controlRoom.noura;
  return (
    <section id="noura" aria-label={t.aria} className="bg-slate-deep py-16 text-white sm:py-24">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-16">
        <div className="reveal mots">
          <Image src="/brand/noura.webp" alt="Noura" width={112} height={112} className="h-24 w-24 rounded-full object-cover sm:h-28 sm:w-28" />
          <h2 className="lp-h2 mt-7">
            <Words text={t.title} />
          </h2>
          <p className="suite lp-lead mt-5 max-w-[46ch] text-white/75">{t.lead}</p>
        </div>
        <div className="stagger grid gap-10 sm:grid-cols-2 sm:gap-8">
          {t.sides.map((side) => (
            <div key={side.name} className="reveal">
              <h3 className="lp-h3">{side.name}</h3>
              <ul role="list" className="mt-4 divide-y divide-white/15 border-t border-white/15">
                {side.points.map((point) => (
                  <li key={point} className="flex items-start gap-3 py-3.5 text-[15px] leading-6 text-white/85">
                    <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-brand" strokeWidth={2.5} />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
