import SectionIntro from "./SectionIntro";
import type { Dictionary } from "@/lib/i18n/fr";

/* Les vrais menus de la console, dans leurs vrais groupes. Un test compare ces
 * noms au dictionnaire de la barre latérale : renommer un menu sans mettre la
 * landing à jour échoue, au lieu de laisser une page qui ment. Les outils
 * encore « À intégrer » de l'Atelier (VLAN, Wi-Fi entreprise, rapports
 * Telegram) n'y figurent pas. */
export default function ConsoleSection({ dict }: { dict: Dictionary }) {
  const t = dict.controlRoom.console;
  return (
    <section id="console" aria-label={t.aria} className="border-b border-line bg-paper py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionIntro title={t.title} marker={t.marker} lead={t.lead} align="left" />
        <div className="stagger mt-12 grid gap-x-8 gap-y-12 sm:mt-16 sm:grid-cols-2 lg:grid-cols-4">
          {t.groups.map((group) => (
            <div key={group.name} className="reveal min-w-0">
              <h3 className="lp-h3 border-b-2 border-ink pb-3 text-ink">{group.name}</h3>
              <dl className="divide-y divide-line">
                {group.items.map((item) => (
                  <div key={item.name} className="py-3.5">
                    <dt className="text-base font-semibold leading-6 text-ink">{item.name}</dt>
                    <dd className="lp-text mt-0.5 text-ink-soft">{item.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
