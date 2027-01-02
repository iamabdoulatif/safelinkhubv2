import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Words from "./Words";
import VendorMarquee from "./VendorMarquee";
import ScrollFilm from "./ScrollFilm";
import { type PlatformStats } from "@/lib/landing/platform-stats";
import type { Dictionary } from "@/lib/i18n/fr";
import { type Locale, localeHref } from "@/lib/i18n/config";
import { VPN_TRIAL_DAYS } from "@/lib/billing/auto-setup-pricing";

const nf = new Intl.NumberFormat("fr-FR");

const MEDIA = "/landing/port-village-v2";

/** Séquences du film. Celle des téléphones est tirée de la grande : une image
 *  sur deux, en 1440 px (3,5 Mo si l'on va au bout). */
const FULL = { count: 330, path: `${MEDIA}/frames/{i}.webp` };
const SHARP = { count: 330, path: `${MEDIA}/4k/{i}.webp` };
const LIGHT = { count: 165, path: `${MEDIA}-tel/{i}.webp` };
const DESKTOP = "(min-width: 1024px) and (orientation: landscape) and (pointer: fine)";
const AFTER_FILM = "apres-le-film";

/* Hero « Du premier port au dernier village » : dix scènes jouées par le
 * défilement. Les appareils s'ouvrent, la baie se démonte puis se remonte, les
 * bureaux et les villages se relient, et la dernière image porte l'inscription.
 *
 * LES CHIFFRES SONT RÉELS. Les cartes du hero ont affiché pendant plusieurs
 * jours des montants de maquette alors que la base comptait presque zéro. La
 * bande de chiffres ne porte AUCUN montant : deux volumes mesurés (routeurs
 * supervisés, sessions en cours), masqués si la base n'a pas répondu, et deux
 * faits produit (essai, opérateurs mobile money). Voir platform-stats.ts.
 *
 * Le film est modélisé en 3D d'après les photos des appareils. Les villages
 * sont imaginaires : ce n'est pas une carte de couverture. Le texte vit ici,
 * dans le HTML, jamais dans l'image. */
export default function Hero({
  dict,
  locale,
  stats,
}: {
  dict: Dictionary;
  locale: Locale;
  stats: PlatformStats;
}) {
  const t = dict.hero;
  const chiffres = [
    {
      label: t.cards.routers,
      value: stats.routers > 0 ? nf.format(stats.routers) : undefined,
      sub: t.cards.routersSub,
    },
    {
      label: t.cards.sessions,
      value: stats.sessions > 0 ? nf.format(stats.sessions) : undefined,
      sub: t.cards.sessionsSub,
    },
    { label: t.cards.trial, value: t.cards.trialValue(VPN_TRIAL_DAYS), sub: t.cards.trialSub },
    {
      label: t.cards.mobileMoney,
      value: String(stats.mobileMoney.length),
      sub: stats.mobileMoney.join(" · "),
    },
  ].filter((c) => c.value !== undefined);

  return (
    <div className="bg-slate-deep">
      {/* L'affiche part avec le HTML : c'est la plus grande image du premier écran. */}
      <link rel="preload" as="image" href={LIGHT.path.replace("{i}", "001")} fetchPriority="high" media={`not all and ${DESKTOP}`} />
      <link rel="preload" as="image" href={FULL.path.replace("{i}", "001")} fetchPriority="high" media={DESKTOP} />
      <ScrollFilm
        full={FULL}
        sharp={SHARP}
        light={LIGHT}
        stages={[...t.film]}
        labels={{ scroll: t.scroll, ...t.filmUi }}
        afterId={AFTER_FILM}
        finale={
          <>
            <Link href={localeHref("/auth/register", locale)} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-brand px-6 text-base font-semibold text-slate-deep transition-colors hover:bg-white">
              {t.submit}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link href={localeHref("/contact", locale)} className="inline-flex min-h-12 items-center rounded-full border border-white/50 bg-slate-deep/70 px-6 text-base font-semibold text-white transition-colors hover:border-white">
              {dict.finalCta.secondary}
            </Link>
          </>
        }
      >
        <h1 className="lp-ouverture mots-direct">
          <Words text={t.titleA} />
          <span className="block text-brand">
            <Words text={t.titleMark} from={2} />
          </span>
        </h1>
        <p className="lp-lead mt-6 max-w-[34ch] text-white sm:max-w-md">{t.lead}</p>

        {/* Capture e-mail — l'inscription se termine sur /auth/register, qui
            pré-remplit le champ à partir du paramètre d'URL. */}
        <form
          action={localeHref("/auth/register", locale)}
          method="get"
          className="mt-8 flex w-full max-w-md flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="hero-email" className="sr-only">
            {t.emailLabel}
          </label>
          <input
            id="hero-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t.emailPlaceholder}
            className="min-h-12 min-w-0 flex-1 rounded-full border border-white/45 bg-white/10 px-5 text-base text-white placeholder:text-white/75 focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-slate-deep transition-colors hover:bg-brand"
          >
            {t.submit}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </form>
        <p className="mt-3 text-[13px] leading-5 text-white/85">
          {/* Un SEUL nœud texte : ce Next avale l'espace entre {expr} et le
              texte adjacent au rendu serveur. */}
          {t.microcopy(VPN_TRIAL_DAYS)}
        </p>
      </ScrollFilm>

      {/* Chiffres réels — aucun montant. Flex et non grille : un volume
          masqué ne laisse pas de case vide. */}
      <div id={AFTER_FILM} tabIndex={-1} className="scroll-mt-16 border-t border-white/20 outline-none">
        <dl className="stagger mx-auto flex max-w-6xl flex-wrap gap-px bg-white/20">
          {chiffres.map((c) => (
            <div key={c.label} className="reveal min-w-0 flex-1 basis-[9rem] bg-slate-deep px-6 py-6">
              <dt className="text-[13px] text-white/85">{c.label}</dt>
              <dd className="mt-1 text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-white sm:text-4xl">{c.value}</dd>
              <dd className="mt-1 text-[13px] leading-5 text-white/85">{c.sub}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Bande de compatibilité constructeurs — logos défilants */}
      <VendorMarquee dict={dict} />
    </div>
  );
}
