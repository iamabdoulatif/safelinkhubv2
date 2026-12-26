"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  ChevronDown,
  Menu,
  PanelLeftClose,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import NavRail from "./NavRail";
import UserMenu from "./UserMenu";
import Logo from "./landing/Logo";
import { LangPillForm } from "@/components/LangPill";
import type { Locale } from "@/lib/i18n/config";
import type { AdminDictionary } from "@/lib/i18n/admin/fr";
import { KYC_TABS } from "@/lib/kyc/statuses";
import { can } from "@/lib/auth/roles";
import {
  groupeOuvert,
  isNavActive,
  navGroups,
  spaceOf,
  spaces,
  topLinks,
  type NavDict,
  type NavGroup,
  type NavLink,
  type SectionKey,
} from "./admin-nav";

/** Lien de page. La page courante est un aplat orange plein ; ailleurs, la
 * pastille ne sert que de puce. Aucune icône — les icônes appartiennent aux
 * groupes. */
function PageLink({
  href,
  label,
  active,
  onNavigate,
  badge,
  badgeTitle,
}: {
  href: string;
  label: string;
  active: boolean;
  onNavigate: () => void;
  badge?: number;
  badgeTitle?: string;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-lg py-2 pl-3 pr-2.5 text-sm transition-colors ${
        active
          ? "bg-brand font-semibold text-slate-deep"
          : "font-medium text-ink-soft hover:bg-clay hover:text-ink"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
          active ? "bg-slate-deep" : "bg-line"
        }`}
      />
      <span className="truncate">{label}</span>
      {badge && badge > 0 ? (
        <span
          title={badgeTitle}
          className="ml-auto rounded-full bg-warn px-1.5 py-0.5 text-xs font-bold text-white"
        >
          {badge}
          <span className="sr-only"> — {badgeTitle}</span>
        </span>
      ) : null}
    </Link>
  );
}

export default function AdminSidebar({
  orgName,
  userName,
  userEmail,
  superadmin,
  role,
  pendingAuthorizations = 0,
  pendingLabel,
  nav,
  language,
  locale,
  initialCompact = false,
  initialSimple = false,
}: {
  orgName: string;
  userName: string;
  userEmail: string;
  superadmin: boolean;
  /** Rôle du visiteur — décide des entrées visibles. */
  role: string;
  /** Nombre de demandes d'autorisation en attente (badge in-app). */
  pendingAuthorizations?: number;
  /** Texte du badge, déjà interpolé côté serveur. */
  pendingLabel?: string;
  nav: NavDict;
  language: AdminDictionary["language"];
  locale: Locale;
  /** Barre repliée en rail (≥ lg), relue du cookie par le layout : la page
   *  arrive dans la bonne largeur, sans saut. */
  initialCompact?: boolean;
  /** Menu simple : seulement les pages du quotidien. Relu du cookie, lui aussi. */
  initialSimple?: boolean;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [compact, setCompact] = useState(initialCompact);
  const [simple, setSimple] = useState(initialSimple);
  function choisirMenu(next: boolean) {
    setSimple(next);
    document.cookie = `slh_menu=${next ? "simple" : "complet"}; path=/admin; max-age=31536000; samesite=lax`;
  }
  function replier(next: boolean) {
    setCompact(next);
    document.cookie = `slh_rail=${next ? 1 : 0}; path=/admin; max-age=31536000; samesite=lax`;
    // Le bouton pressé disparaît avec son menu : le focus passe à son inverse.
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-rail-toggle]")?.focus());
  }
  const asideRef = useRef<HTMLElement>(null);

  const isActive = (href: string) => isNavActive(href, pathname);

  const visible = (link: NavLink) =>
    (!link.need || can(role, link.need)) &&
    // Le menu simple ne cache jamais la page où l'on se trouve.
    (!simple || !link.advanced || isActive(link.href));
  const espaces = spaces.filter((s) => !s.need || can(role, s.need));
  const espace = spaceOf(pathname);
  const groups: NavGroup[] = navGroups(superadmin)
    .map((group) => ({ ...group, links: group.links.filter(visible) }))
    // Un rôle restreint peut vider un groupe entier : un intitulé sans rien
    // dessous n'est pas une catégorie, c'est une impasse.
    .filter((group) => group.links.length > 0);

  /* Quel groupe est ouvert : voir groupeOuvert(). Pas d'effet ni d'état dérivé
     à resynchroniser — l'URL est la source, le clic n'est qu'un sursis. */
  const groupeActif = groups.find((g) => g.links.some((l) => isActive(l.href)))?.key ?? null;
  const [choix, setChoix] = useState<{ chemin: string; groupe: SectionKey | null } | null>(null);
  const openGroup = groupeOuvert({ groupeActif, choix, chemin: pathname });
  const toggleGroup = (key: SectionKey) =>
    setChoix({ chemin: pathname ?? "", groupe: openGroup === key ? null : key });

  const closeMobile = () => setMobileOpen(false);

  // Drawer mobile : verrouille le scroll du fond, piège le focus dans le
  // panneau (Tab/Shift+Tab bouclent), Échap ferme, et le focus revient à
  // l'élément déclencheur à la fermeture.
  useEffect(() => {
    if (!mobileOpen) return;
    const aside = asideRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    aside?.querySelector<HTMLElement>("a[href], button")?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        closeMobile();
        return;
      }
      if (e.key !== "Tab" || !aside) return;
      const focusables = aside.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [mobileOpen]);

  return (
    <>
      {/* Mobile top bar */}
      <div className="fixed left-0 right-0 top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-paper px-4 console-nuit lg:hidden">
        <button
          onClick={() => setMobileOpen(true)}
          className="-ml-1.5 flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-clay"
          aria-label={nav.openMenu}
          aria-expanded={mobileOpen}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <Link href="/" aria-label={nav.backToLanding} className="flex h-11 items-center">
          <Logo dark />
        </Link>
        <div className="w-11" />
      </div>

      {/* Mobile overlay — aplat opaque, pas de blur */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={closeMobile}
          role="button"
          aria-label={nav.closeMenu}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeMobile();
          }}
        />
      )}

      {compact && (
        <NavRail
          groups={groups}
          isActive={isActive}
          pending={pendingAuthorizations}
          pendingLabel={pendingLabel}
          nav={nav}
          onExpand={() => replier(false)}
        >
          <UserMenu compact userName={userName} userEmail={userEmail} superadmin={superadmin}>
            <LangPillForm locale={locale} label={language.label} />
          </UserMenu>
        </NavRail>
      )}

      {/* Barre latérale — tiroir sous lg ; au-delà, dépliée sauf en rail. */}
      <aside
        ref={asideRef}
        className={`console-nuit fixed inset-y-0 left-0 z-50 flex w-72 flex-shrink-0 flex-col overscroll-contain border-r border-line bg-paper transition-transform duration-300 ease-in-out lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:self-start lg:translate-x-0 ${compact ? "lg:hidden" : ""} ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Mobile close button inside sidebar */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <Link
            href="/"
            onClick={closeMobile}
            aria-label={nav.backToLanding}
          >
            <Logo dark />
          </Link>
          <button
            onClick={closeMobile}
            className="-mr-2.5 flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-clay lg:hidden"
            aria-label={nav.closeMenu}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-rail-toggle
            onClick={() => replier(true)}
            aria-label={nav.collapseMenu}
            title={nav.collapseMenu}
            className="-mr-2 hidden h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-clay hover:text-ink lg:flex"
          >
            <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-line-soft px-4 py-3">
          <Link
            href="/admin/profile#organisation"
            onClick={closeMobile}
            title={orgName}
            className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-sm font-semibold text-ink hover:bg-clay"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-ink font-display text-xs font-bold text-paper">
              {orgName.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 truncate">{orgName}</span>
            <ArrowUpRight className="ml-auto h-3.5 w-3.5 shrink-0 text-ink-soft" />
          </Link>
          <nav aria-label={nav.spacesLabel} className="mt-2 flex gap-1 rounded-xl bg-clay p-1">
            {espaces.map(({ key, href, icon: Icon }) => (
              <Link
                key={key}
                href={href}
                onClick={closeMobile}
                aria-current={espace === key ? "true" : undefined}
                className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs transition-colors ${
                  espace === key ? "bg-ink font-semibold text-paper" : "font-medium text-ink-soft hover:text-ink"
                }`}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                <span className="max-w-full truncate">{nav.spaces[key]}</span>
              </Link>
            ))}
          </nav>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {topLinks.map(({ href, key, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={closeMobile}
              aria-current={isActive(href) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm transition-colors ${
                isActive(href)
                  ? "bg-brand font-semibold text-slate-deep"
                  : "font-medium text-ink hover:bg-clay"
              }`}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{nav.links[key]}</span>
            </Link>
          ))}

          {groups.map(({ key, icon: Icon, links }) => {
            const open = openGroup === key;
            const holdsActive = links.some((l) => isActive(l.href));
            const pending = key === "superadmin" ? pendingAuthorizations : 0;
            return (
              <div key={key}>
                <button
                  type="button"
                  onClick={() => toggleGroup(key)}
                  aria-expanded={open}
                  aria-controls={`nav-groupe-${key}`}
                  className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm font-semibold transition-colors ${
                    open ? "text-ink" : "text-ink-soft hover:bg-clay hover:text-ink"
                  }`}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{nav.sections[key]}</span>
                  {/* Replié, un groupe doit encore dire ce qu'il contient
                      d'important : la page où l'on se trouve, et les demandes
                      en attente. Déplié, ses entrées le disent déjà. */}
                  {!open && holdsActive && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-brand-deep"
                    />
                  )}
                  {!open && pending > 0 && (
                    <span
                      title={pendingLabel}
                      className="rounded-full bg-warn px-1.5 py-0.5 text-xs font-bold text-white"
                    >
                      {pending}
                      <span className="sr-only"> — {pendingLabel}</span>
                    </span>
                  )}
                  <ChevronDown
                    className={`ml-auto h-3.5 w-3.5 flex-shrink-0 text-ink-soft transition-transform duration-200 ${
                      open ? "rotate-0" : "-rotate-90"
                    }`}
                  />
                </button>

                {open && (
                  <ul
                    id={`nav-groupe-${key}`}
                    className="animate-nav-unfold ml-[1.15rem] space-y-0.5 border-l border-line-soft py-0.5 pl-2"
                  >
                    {links.map(({ href, key: linkKey }) => (
                      <li key={href}>
                        <PageLink
                          href={href}
                          label={nav.links[linkKey]}
                          active={isActive(href)}
                          onNavigate={closeMobile}
                          badge={href === "/admin/authorizations" ? pendingAuthorizations : 0}
                          badgeTitle={pendingLabel}
                        />
                        {/* Les files du parcours KYC se déplient SUR PLACE quand
                            on est dans la section — un examinateur saute d'une
                            file à l'autre sans repasser par la page d'accueil. */}
                        {href === "/admin/kyc" && isActive("/admin/kyc") && (
                          <ul className="mb-1 ml-4 space-y-0.5 border-l border-line-soft pl-2">
                            {KYC_TABS.map((t) => (
                              <li key={t.key}>
                                <Link
                                  href={`/admin/kyc?statut=${t.key}`}
                                  onClick={closeMobile}
                                  className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:bg-clay hover:text-ink"
                                >
                                  {t.label}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <button
          type="button"
          role="switch"
          aria-checked={simple}
          onClick={() => choisirMenu(!simple)}
          className="flex min-h-11 items-center gap-3 border-t border-line-soft px-5 py-2 text-left text-sm font-medium text-ink-soft hover:text-ink"
        >
          {nav.simpleMenu}
          <span
            aria-hidden="true"
            className={`ml-auto flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${simple ? "bg-brand" : "bg-line-strong"}`}
          >
            <span className={`h-4 w-4 rounded-full bg-white transition-transform ${simple ? "translate-x-4" : ""}`} />
          </span>
        </button>

        {/* Sélecteur de langue — action serveur : un cookie ne peut pas être
            posé pendant le rendu, les en-têtes sont déjà partis. */}
        <div className="flex items-center gap-3 border-t border-line-soft px-5 py-2">
          <span className="truncate text-sm font-medium text-ink-soft">{language.label}</span>
          <LangPillForm locale={locale} label={language.label} className="ml-auto" />
        </div>

        <UserMenu
          userName={userName}
          userEmail={userEmail}
          superadmin={superadmin}
          onNavigate={closeMobile}
        />
      </aside>
    </>
  );
}
