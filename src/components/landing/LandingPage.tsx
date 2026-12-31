import { getPublicAutoSetupPrices } from "@/lib/billing/auto-setup-prices";
import BackToTop from "@/components/BackToTop";
import Reveal from "@/components/motion/Reveal";
import AnnounceBar from "./AnnounceBar";
import LandingNav from "./LandingNav";
import CamerasSection from "./CamerasSection";
import ConsoleSection from "./ConsoleSection";
import NouraSection from "./NouraSection";
import Hero from "./Hero";
import { AutopilotSection, CockpitSection, SitesSection } from "./ControlRoomSections";
import ProductDemo from "./ProductDemo";
import PaymentsSection from "./PaymentsSection";
import ResellerSection from "./ResellerSection";
import SafecoinSection from "./SafecoinSection";
import Testimonials from "./Testimonials";
import BlogTeaser from "./BlogTeaser";
import FaqSection from "./FaqSection";
import FinalCta from "./FinalCta";
import LandingFooter from "./LandingFooter";
import type { Dictionary } from "@/lib/i18n/fr";
import type { Locale } from "@/lib/i18n/config";
import type { PlatformStats } from "@/lib/landing/platform-stats";

/* Composition unique de la landing, rendue par les DEUX routes (/ et /en).
 *
 * Sans elle, ajouter une section demanderait de penser à la déclarer deux fois
 * — et l'oubli ne casserait rien : la page anglaise perdrait simplement un
 * bloc, en silence. */
export default async function LandingPage({
  dict,
  locale,
  stats,
}: {
  dict: Dictionary;
  locale: Locale;
  stats: PlatformStats;
}) {
  const prices = await getPublicAutoSetupPrices();
  /* Fonctionnalités, plateforme et matériel sont partis sur /services ; la
     grille tarifaire sur /vpn. Déplacés, pas recopiés : deux pages servant le
     même contenu se concurrenceraient au référencement. La landing garde ce
     qui convertit — accroche, preuve, démonstration, revendeurs, avis, FAQ. */
  return (
    /* `lang` sur le sous-arbre : le layout racine est au-dessus des routes et
       code <html lang="fr"> en dur. C'est un attribut global, honoré par les
       lecteurs d'écran pour tout ce qu'il contient — sans quoi la page
       anglaise serait lue avec la prononciation française. Le correctif
       complet (<html lang>) suppose de déplacer les routes sous app/[lang]. */
    <div lang={locale} className="theme-slate landing flex flex-1 flex-col">
      <AnnounceBar dict={dict} locale={locale} />
      <LandingNav nav={dict.nav} locale={locale} overFilm />
      <main>
        <Hero dict={dict} locale={locale} stats={stats} />
        <CockpitSection dict={dict} />
        <AutopilotSection dict={dict} />
        <SitesSection dict={dict} />
        <ConsoleSection dict={dict} />
        <NouraSection dict={dict} />
        <ProductDemo dict={dict} locale={locale} prices={prices} />
        <PaymentsSection dict={dict} />
        <CamerasSection dict={dict} locale={locale} />
        <ResellerSection dict={dict} locale={locale} prices={prices} />
        <SafecoinSection dict={dict} locale={locale} prices={prices} />
        <Testimonials dict={dict} locale={locale} />
        <BlogTeaser dict={dict} locale={locale} />
        <FaqSection dict={dict} />
        <FinalCta dict={dict} locale={locale} />
      </main>
      <LandingFooter dict={dict} locale={locale} />
      <BackToTop label={dict.backToTop} />
      <Reveal />
    </div>
  );
}
