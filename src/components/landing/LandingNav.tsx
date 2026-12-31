"use client";

import { useEffect, useState } from "react";
import { LangPillLinks } from "@/components/LangPill";
import Link from "next/link";
import { LayoutDashboard, Menu, Search, X } from "lucide-react";
import ServicesMenu from "./ServicesMenu";
import { readAuthHint } from "@/lib/auth/auth-hint";
import Logo from "./Logo";
import { usePathname } from "next/navigation";
import type { Dictionary } from "@/lib/i18n/fr";
import {
  type Locale,
  localeHref,
  switchLocalePath,
} from "@/lib/i18n/config";

// Navigation principale volontairement COURTE. Elle comptait neuf entrées, dont
// six ancres vers des sections de cette même page — une barre saturée où plus
// rien ne ressortait.
//
// Matériel, Tarifs, Safecoin et FAQ n'y figurent plus : leurs sections restent
// en place sur la landing (on y arrive en faisant défiler), Tarifs et FAQ sont
// repris dans le pied de page.
/* Ce composant est CLIENT : il ne peut recevoir que des données sérialisables.
 * Lui passer le dictionnaire entier échouait au build — il contient des
 * fonctions d'interpolation (`trial`, `microcopy`…), que React refuse de faire
 * traverser la frontière serveur/client. On ne passe donc que la tranche `nav`,
 * qui n'est faite que de chaînes. */
type Nav = Dictionary["nav"];

const navLinks = (nav: Nav) =>
  [
    /* Le header ne pointe plus vers des ancres de la landing : chaque entrée
       mène à une page où le contenu est réellement rangé. « Fonctionnalités »
       et « Plateforme » sont devenues /services, l'accès distant a sa page
       /vpn, et le blog vit sous /formations. */
    { href: "/vpn", label: nav.vpn },
    { href: "/formations", label: nav.training },
    /* Le blog revient dans le header : il est resté atteignable depuis
       /formations tout ce temps, mais six articles publiés méritent leur
       propre entrée plutôt qu'un détour. */
    { href: "/blog", label: nav.blog },
    { href: "/boutique", label: nav.shop },
    { href: "/contact", label: nav.contact },
  ] as const;

const mobileLinkClass = "flex min-h-12 items-center px-4 py-3 font-display text-base font-bold text-ink transition-colors hover:bg-clay focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-deep focus-visible:outline-offset-[-2px]";

export default function LandingNav({
  anchorPrefix = "",
  nav,
  locale,
  overFilm = false,
}: {
  anchorPrefix?: string;
  /** Accueil : barre transparente tant que le film (#film) passe dessous. */
  overFilm?: boolean;
  nav: Nav;
  locale: Locale;
}) {
  const links = navLinks(nav);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Le cookie de session est httpOnly : on interroge /api/session côté
  // client plutôt que de lire cookies() dans les pages, ce qui rendrait
  // dynamiques des pages aujourd'hui statiques (/, /blog, /contact).
  // Cookie-indice (non secret) lu a l initialisation : le bon CTA s affiche
  // des le premier rendu client, sans flash Connexion. /api/session confirme.
  const [authenticated, setAuthenticated] = useState(readAuthHint);

  const [onFilm, setOnFilm] = useState(overFilm);
  useEffect(() => {
    const film = overFilm && document.getElementById("film");
    if (!film) return;
    // Le film passe sous la barre tant que son bas n'est pas remonté à sa mi-hauteur.
    const seen = new IntersectionObserver(([entry]) => setOnFilm(entry.isIntersecting), { rootMargin: "-34px 0px 0px 0px" });
    seen.observe(film);
    return () => seen.disconnect();
  }, [overFilm]);

  // Échap ferme le menu sans modifier le défilement de la page.
  useEffect(() => {
    if (!open) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("keydown", surTouche);
    };
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setAuthenticated(!!data?.authenticated);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Seules les ancres ont besoin du préfixe (retour vers la landing depuis
  // /auth, /blog, /contact…) — les vraies routes restent telles quelles.
  /* « Page courante » se juge SANS le préfixe de langue : sur /en/contact,
     l'entrée Contact doit s'allumer comme sur /contact. Comparaison exacte
     pour la racine, par préfixe ailleurs, sinon /services allumerait aussi
     /services/hotspot — ce qui est voulu — mais /vpn n'allumerait rien sur
     une sous-page qu'il n'a pas. */
  const cheminSansLangue = (pathname ?? "/").replace(/^\/en(?=\/|$)/, "") || "/";
  const estCourante = (href: string) =>
    href === "/" ? cheminSansLangue === "/" : cheminSansLangue.startsWith(href);

  const getHref = (href: string) =>
    href.startsWith("#") ? `${anchorPrefix}${href}` : localeHref(href, locale);

  return (
    <header data-film={onFilm && !open ? "" : undefined} className={`sticky top-0 ${open ? "z-[60]" : "z-30"} border-b border-line bg-paper`}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:gap-0">
        <Link href={localeHref("/", locale)} aria-label={nav.home} className="xl:mr-10">
          <Logo dark={onFilm && !open} />
        </Link>

        {/* lg (1024) et non md (768) : à 768 px la barre complète réclamait
            1055 px — les liens chevauchaient le logo, « Connexion » et « English »
            sortaient de l'écran, et TOUTE la page défilait latéralement sur iPad
            portrait. Mesuré à 1024 px avec les seules entrées gardées ici : 884 px.
            Les 40 px après le logo (xl) sont pris sur l'écart entre les liens
            (28 → 20 px) : visiteur non connecté, la barre est pleine dès 1280 px,
            et à 1024 px il ne reste même pas ces 40 px. */}
        <nav
          aria-label={nav.mainNav}
          className="hidden min-w-0 items-center gap-5 text-sm font-semibold text-ink lg:flex"
        >
          <ServicesMenu menu={nav.servicesMenu} locale={locale} />
          {links.map((l) =>
            l.href.startsWith("#") ? (
              <a key={l.href} href={getHref(l.href)} className="nav-link px-1 text-ink">
                <span>{l.label}</span>
              </a>
            ) : (
              <Link
                key={l.href}
                href={getHref(l.href)}
                aria-current={estCourante(l.href) ? "page" : undefined}
                className="nav-link px-1 text-ink"
              >
                <span>{l.label}</span>
              </Link>
            ),
          )}
        </nav>

        <div className="flex items-center gap-3">
          {/* La loupe précède le ternaire : elle s'affiche que l'on soit
              connecté ou non. Masquée sous sm, où le menu mobile la reprend. */}
          <Link
            href={localeHref("/recherche", locale)}
            aria-label={nav.searchLabel}
            title={nav.search}
            className="hidden h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-clay hover:text-brand-deep lg:inline-flex"
          >
            <Search aria-hidden="true" className="h-4 w-4" />
          </Link>
          {authenticated ? (
            /* Sous 448 px, le libellé ne tient pas à côté du logo et du menu :
               la forme compacte évite le contact. L'icône reste, le
               nom passe aux lecteurs d'écran. */
            <Link href="/admin" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 slate-btn slate-btn-dark px-3 py-2 text-sm min-[448px]:px-4">
              <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
              <span className="sr-only min-[448px]:not-sr-only">{nav.dashboard}</span>
            </Link>
          ) : (
            <>
              <Link href={localeHref("/auth/login", locale)} className="hidden min-h-11 items-center justify-center gap-2 slate-btn slate-btn-ghost px-4 py-2 text-sm xl:inline-flex">
                {nav.signIn}
              </Link>
              <Link href={localeHref("/auth/register", locale)} className="inline-flex min-h-11 items-center justify-center gap-2 slate-btn slate-btn-primary px-4 py-2 text-sm">
                {nav.getStarted}
              </Link>
            </>
          )}
          {/* Des LIENS : la bascule marche sans JavaScript et renvoie
              l'ÉQUIVALENT de la page courante (/contact → /en/contact).
              `max-sm:hidden` et non `hidden sm:inline-flex` : le `inline-flex`
              de la pastille l'emportait sur `hidden`, et ses 122 px
              poussaient le bouton menu hors de l'écran sous 640 px. Le menu
              mobile reprend la bascule. */}
          <LangPillLinks
            locale={locale}
            label={nav.switchLabel}
            hrefFor={(to) => switchLocalePath(pathname, to)}
            className="max-sm:hidden"
          />

          <button
            type="button"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? nav.closeMenu : nav.openMenu}
            onClick={() => setOpen((v) => !v)}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink lg:hidden"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="mobile-menu"
          aria-label={nav.mobileNav}
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain border-t border-line bg-clay px-4 pt-4 shadow-xl lg:hidden"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <ul role="list" className="overflow-hidden rounded-lg border border-line-soft bg-paper divide-y divide-line-soft">
            {/* Sur mobile il n'y a pas de survol : les services sont dépliés
                d'emblée plutôt que cachés derrière un geste impossible. Le
                menu déroulant, lui, reste réservé au desktop. */}
            <li className="bg-ink px-4 py-3">
              <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-white before:block before:h-2 before:w-2 before:rounded-full before:bg-[#D5F43B] before:content-['']">
                {nav.servicesMenu.label}
              </span>
            </li>
            {[
              { href: "/vpn", label: nav.servicesMenu.vpnTitle },
              { href: "/services/hotspot", label: nav.servicesMenu.hotspotTitle },
              { href: "/services/videosurveillance", label: nav.servicesMenu.cameraTitle },
              { href: "/services/firewall", label: nav.servicesMenu.firewallTitle },
              { href: "/services", label: nav.servicesMenu.all },
            ].map((service) => (
              <li key={service.href}>
                <Link
                  href={localeHref(service.href, locale)}
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center px-4 py-2 pl-6 text-sm font-semibold text-ink transition-colors hover:bg-clay focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-deep focus-visible:outline-offset-[-2px]"
                >
                  {service.label}
                </Link>
              </li>
            ))}
            <li className="bg-clay px-4 py-2 font-mono text-xs font-semibold uppercase tracking-widest text-ink-soft">{nav.explore}</li>
            {links.map((l) => (
              <li key={l.href}>
                {l.href.startsWith("#") ? (
                  <a href={getHref(l.href)} onClick={() => setOpen(false)} className={mobileLinkClass}>
                    {l.label}
                  </a>
                ) : (
                  <Link href={getHref(l.href)} onClick={() => setOpen(false)} className={mobileLinkClass}>
                    {l.label}
                  </Link>
                )}
              </li>
            ))}
            <li>
              <Link
                href={localeHref("/recherche", locale)}
                onClick={() => setOpen(false)}
                className={mobileLinkClass}
              >
                {nav.search}
              </Link>
            </li>
            <li className="px-6 py-3 sm:hidden">
              <LangPillLinks
                locale={locale}
                label={nav.switchLabel}
                hrefFor={(to) => switchLocalePath(pathname, to)}
                onNavigate={() => setOpen(false)}
              />
            </li>
            <li>
              <Link
                href={authenticated ? "/admin" : localeHref("/auth/login", locale)}
                onClick={() => setOpen(false)}
                className="flex min-h-12 items-center bg-ink px-4 py-3 font-display text-base font-bold text-white transition-colors hover:bg-brand-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-[-3px]"
              >
                {authenticated ? nav.dashboard : nav.signIn}
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
