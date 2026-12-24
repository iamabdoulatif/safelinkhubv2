"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETTINGS_SECTIONS, settingsLabel } from "./sections";

/**
 * Navigation du hub : menu repliable sur mobile, onglets sur plusieurs lignes au besoin.
 * Horizontale et non latérale : l'assistant de configuration routeur et son
 * éditeur de topologie ont besoin de toute la largeur. Les anciens onglets
 * « chemise » en gras et lime appartenaient à la charte Bitume.
 */
export default function SettingsTabs({ locale }: { locale: "fr" | "en" }) {
	const pathname = usePathname();
	const sections = SETTINGS_SECTIONS.map((section) => ({ ...section, label: settingsLabel(section.href, section.label, locale) }));
	// The overview already presents every destination, grouped by purpose.
	if (pathname === "/admin/settings/general") return null;

	return (
		<nav
			aria-label={locale === "en" ? "Settings sections" : "Sections des paramètres"}
			className="mb-8 border-b border-line"
		>
			<details key={pathname} className="mb-3 md:hidden">
				<summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
					<span>
						{locale === "en" ? "Settings: " : "Paramètres : "}
						{sections.find(
							({ href }) =>
								pathname === href || pathname.startsWith(`${href}/`),
						)?.label ?? "Sections"}
					</span>
					<span aria-hidden="true">⌄</span>
				</summary>
				<ul className="mt-2 grid gap-1">
					{sections.map(({ href, label, icon: Icon }) => {
						const active = pathname === href || pathname.startsWith(`${href}/`);
						return (
							<li key={href}>
								<Link
									href={href}
									aria-current={active ? "page" : undefined}
									className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm ${active ? "bg-brand/20 font-semibold text-ink" : "text-ink-soft hover:bg-clay hover:text-ink"}`}
								>
									<Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
									<span className="min-w-0 break-words">{label}</span>
								</Link>
							</li>
						);
					})}
				</ul>
			</details>
			<ul className="hidden flex-wrap gap-1 md:flex">
				{sections.map(({ href, label, icon: Icon }) => {
					const active = pathname === href || pathname?.startsWith(`${href}/`);
					return (
						<li key={href} className="shrink-0">
							<Link
								href={href}
								aria-current={active ? "page" : undefined}
								className={`-mb-px flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors ${
									active
										? "border-ink font-semibold text-ink"
										: "border-transparent font-medium text-ink-soft hover:border-line-strong/50 hover:text-ink"
								}`}
							>
								<Icon
									aria-hidden="true"
									className={`h-4 w-4 shrink-0 ${active ? "text-brand-deep" : ""}`}
								/>
								{label}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
