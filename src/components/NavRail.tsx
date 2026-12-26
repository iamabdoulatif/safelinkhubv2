"use client";

import Link from "next/link";
import { PanelLeftOpen, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { LogoMark } from "./landing/Logo";
import { topLinks, type NavDict, type NavGroup } from "./admin-nav";

const ITEM =
  "relative flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center text-[11px] font-medium leading-tight transition-colors";
const ON = "bg-brand font-semibold text-slate-deep";
const OFF = "text-ink-soft hover:bg-clay hover:text-ink";

/** Pose le menu volant à hauteur de son bouton ; s'il ne tient pas dessous, il
 *  s'ancre au bas de l'écran. Le reste (Échap, clic dehors, retour du focus)
 *  est natif. La hauteur est estimée : fermé, un popover ne se mesure pas. */
function placer(event: MouseEvent<HTMLButtonElement>, liens: number) {
  const button = event.currentTarget;
  const box = button.getBoundingClientRect();
  const menu = button.popoverTargetElement as HTMLElement | null;
  if (!menu) return;
  const tient = box.top + 56 + liens * 40 < window.innerHeight;
  menu.style.left = `${box.right + 12}px`;
  menu.style.top = tient ? `${box.top}px` : "auto";
  menu.style.bottom = tient ? "auto" : "12px";
}

function Contenu({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon aria-hidden="true" className="h-5 w-5" />
      <span className="max-w-full [overflow-wrap:anywhere]">{label}</span>
    </>
  );
}

/**
 * Rail compact : la barre latérale repliée (≥ lg). Sept métiers, icône ET mot
 * — une icône seule se devine, elle ne se lit pas. Les pages d'un métier
 * s'ouvrent dans un menu volant (`popover` natif : au-dessus de tout, fermé
 * par Échap ou un clic ailleurs).
 *
 * Le téléphone garde son tiroir complet : il n'a pas de place à gagner.
 */
export default function NavRail({
  groups,
  isActive,
  pending,
  pendingLabel,
  nav,
  onExpand,
  children,
}: {
  groups: NavGroup[];
  isActive: (href: string) => boolean;
  pending: number;
  pendingLabel?: string;
  nav: NavDict;
  onExpand: () => void;
  /** Menu du compte, en pied de rail. */
  children: ReactNode;
}) {
  return (
    <aside className="console-nuit sticky top-0 hidden h-dvh w-24 shrink-0 flex-col self-start border-r border-line bg-paper lg:flex">
      <Link
        href="/"
        aria-label={nav.backToLanding}
        className="flex h-14 shrink-0 items-center justify-center border-b border-line"
      >
        <LogoMark dark className="h-8 w-8" />
      </Link>

      <nav className="flex-1 space-y-1 overflow-y-auto px-1.5 py-3">
        {topLinks.map(({ href, key, icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(href) ? "page" : undefined}
            className={`${ITEM} ${isActive(href) ? ON : OFF}`}
          >
            <Contenu icon={icon} label={nav.links[key]} />
          </Link>
        ))}

        {groups.map(({ key, icon, links }) => {
          const badge = key === "superadmin" ? pending : 0;
          return (
            <div key={key}>
              <button
                type="button"
                popoverTarget={`rail-${key}`}
                onClick={(event) => placer(event, links.length)}
                className={`${ITEM} ${links.some((link) => isActive(link.href)) ? ON : OFF}`}
              >
                <Contenu icon={icon} label={nav.sections[key]} />
                {badge > 0 && (
                  <span className="absolute right-2 top-1 rounded-full bg-warn px-1.5 text-[11px] font-bold leading-[1.125rem] text-white">
                    <span aria-hidden="true">{badge}</span>
                    <span className="sr-only">{pendingLabel}</span>
                  </span>
                )}
              </button>
              <div
                id={`rail-${key}`}
                popover="auto"
                aria-label={nav.sections[key]}
                className="inset-auto m-0 max-h-[calc(100dvh-1.5rem)] w-60 overflow-y-auto rounded-xl border border-line bg-paper p-2 text-ink shadow-menu"
              >
                <p className="px-3 pb-2 pt-1 text-[13px] font-semibold text-ink">{nav.sections[key]}</p>
                <ul role="list" className="space-y-0.5">
                  {links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        aria-current={isActive(link.href) ? "page" : undefined}
                        onClick={(event) => event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()}
                        className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                          isActive(link.href) ? "bg-brand font-semibold text-slate-deep" : "text-ink-soft hover:bg-clay hover:text-ink"
                        }`}
                      >
                        {nav.links[link.key]}
                        {link.href === "/admin/authorizations" && pending > 0 && (
                          <span className="rounded-full bg-warn px-1.5 text-xs font-bold text-white">
                            <span aria-hidden="true">{pending}</span>
                            <span className="sr-only">{pendingLabel}</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      <div className="px-1.5 pb-1">
        <button type="button" data-rail-toggle onClick={onExpand} className={`${ITEM} ${OFF}`}>
          <PanelLeftOpen aria-hidden="true" className="h-5 w-5" />
          <span>{nav.expandMenu}</span>
        </button>
      </div>
      {children}
    </aside>
  );
}
