import type { Metadata } from "next";
import ServicePageShell from "@/components/landing/ServicePageShell";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "Caméra de surveillance | SafeLinkHub",
  description: "Installation de caméras de sécurité : enregistreur NVR, DVR ou caméra Wi-Fi, sur votre réseau.",
};

export async function CameraPageContent({ locale }: { locale: Locale }) {
  const dict = await getDictionary(locale);
  const t = dict.servicePages.camera;
  return (
    <ServicePageShell
      dict={dict}
      locale={locale}
      eyebrow={t.eyebrow}
      heading={t.heading}
      lead={t.lead}
      ctaLabel={t.cta}
      ctaHref="/contact"
    >
      {/* Une prestation d'installation : la console n'affiche pas les images,
          et la note le dit. */}
      <dl className="mt-10 divide-y divide-line border-y border-line">
        {dict.controlRoom.cameras.kinds.map((kind) => (
          <div key={kind.name} className="py-5">
            <dt className="text-lg font-semibold text-ink">{kind.name}</dt>
            <dd className="mt-1 text-[15px] leading-7 text-ink-soft">
              {kind.text} {kind.fit}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-base leading-7 text-ink">{t.soon}</p>
      <p className="mt-3 text-sm leading-6 text-ink-soft">{dict.controlRoom.cameras.note}</p>
    </ServicePageShell>
  );
}

export default function CameraPage() {
  return <CameraPageContent locale="fr" />;
}
