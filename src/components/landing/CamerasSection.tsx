import Link from "next/link";
import { ArrowRight } from "lucide-react";
import CameraKinds from "./CameraKinds";
import Words from "./Words";
import type { Dictionary } from "@/lib/i18n/fr";
import { type Locale, localeHref } from "@/lib/i18n/config";

/* Installation de caméras : une prestation, pas une fonction de la console.
 * SafeLinkHub n'affiche ni ne pilote les caméras (« Caméras IP » est encore
 * « Prévu » dans l'Atelier) : la note le dit en toutes lettres. */
export default function CamerasSection({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  const t = dict.controlRoom.cameras;
  return (
    <section id="cameras" aria-label={t.aria} className="overflow-clip bg-slate-deep py-16 text-white sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="reveal mots max-w-3xl">
          <h2 className="lp-h2">
            <Words text={t.title} />
          </h2>
          <p className="suite lp-lead mt-5 max-w-[58ch] text-white/75">{t.lead}</p>
        </div>
        <CameraKinds kinds={t.kinds} choose={t.choose} note={t.note} />
        <Link href={localeHref("/contact", locale)} className="slate-btn slate-btn-primary mt-8 inline-flex items-center gap-2 px-7 py-3.5 text-base">
          {t.cta}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
