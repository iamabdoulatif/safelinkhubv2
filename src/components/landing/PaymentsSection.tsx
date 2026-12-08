import Image from "next/image";
import { ArrowDownToLine, ShieldCheck } from "lucide-react";
import SectionIntro from "./SectionIntro";
import type { Dictionary } from "@/lib/i18n/fr";

/* Moyens réellement branchés au portail (PayMethods.tsx) et aux retraits
 * (payout-catalog.ts). Les retraits ne vont PAS vers une carte bancaire
 * classique : la seule carte est Djamo — ne pas promettre plus. */
const COLLECT = [
  { name: "Wave", logo: "/payment/wave.png" },
  { name: "Orange Money", logo: "/payment/orange.png" },
  { name: "MTN MoMo", logo: "/payment/mtn-momo.png" },
  { name: "Moov Money", logo: "/payment/moov.png" },
  { name: "Djamo", logo: "/payment/djamo.png" },
  { name: "Visa", logo: "/payment/visa.svg" },
  { name: "Mastercard", logo: "/payment/mastercard.svg" },
];

const PAYOUT = COLLECT.filter((m) => ["Wave", "Orange Money", "MTN MoMo", "Moov Money", "Djamo"].includes(m.name));

function Logos({ items }: { items: typeof COLLECT }) {
  return (
    <ul className="mt-5 flex flex-wrap gap-3">
      {items.map((m) => (
        <li key={m.name} className="flex items-center gap-2 border border-line bg-paper px-3 py-2 rounded-xl">
          <Image src={m.logo} alt="" width={28} height={28} className="h-7 w-7 rounded-md object-contain" />
          <span className="text-sm font-semibold text-ink" translate="no">
            {m.name}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function PaymentsSection({ dict }: { dict: Dictionary }) {
  const t = dict.payments;
  return (
    <section id="paiements" aria-label={t.aria} className="border-b border-line py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionIntro eyebrow={t.eyebrow} title={t.title} marker={t.marker} lead={t.lead} />
        <div className="stagger mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="reveal lift slate-card bg-paper p-6 sm:p-8">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
              <ShieldCheck aria-hidden="true" className="h-5 w-5 text-brand-deep" />
              {t.collectTitle}
            </h3>
            <p className="mt-2 text-sm leading-6 text-ink-soft">{t.collectNote}</p>
            <Logos items={COLLECT} />
          </div>
          <div className="reveal lift slate-card bg-paper p-6 sm:p-8">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
              <ArrowDownToLine aria-hidden="true" className="h-5 w-5 text-brand-deep" />
              {t.payoutTitle}
            </h3>
            <p className="mt-2 text-sm leading-6 text-ink-soft">{t.payoutNote}</p>
            <Logos items={PAYOUT} />
          </div>
        </div>
      </div>
    </section>
  );
}
