// Noura sur le portail captif : page légère, ouverte depuis la bulle.
import type { Viewport } from "next";
import { getOrgDial } from "@/lib/portal/org-dial";
import { COUNTRIES, countryFlag } from "@/lib/intl/countries";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { buildRouterLoginUrl } from "@/lib/portal/router-login-url";
import { routeurAvecNoura } from "@/lib/portal/noura-portail";
import NouraPortail from "./NouraPortail";

export const dynamic = "force-dynamic";

/** Chrome Android pose le clavier PAR-DESSUS la page : la zone de saisie disparaissait. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export default async function NouraPortailPage({ searchParams }: { searchParams: Promise<{ slug?: string; routerId?: string }> }) {
  const { slug = "", routerId = "" } = await searchParams;
  const ligne = slug ? await routeurAvecNoura(slug, routerId, "") : null;
  if (!ligne) {
    return <main className="theme-slate grid min-h-dvh place-items-center bg-clay p-6 text-ink">Cette aide n&apos;est pas activée sur ce Wi-Fi.</main>;
  }
  const { dialCode } = await getOrgDial(ligne.router.orgId);
  return (
    <NouraPortail
      slug={slug}
      routerId={ligne.router.id}
      zone={ligne.zone}
      portail={await buildRouterLoginUrl(ligne.router.id)}
      conversation={isMistralConfigured()}
      indicatif={dialCode}
      pays={COUNTRIES.filter((c) => c.iso2 !== "XX").map((c) => ({ d: c.dialCode, f: countryFlag(c.iso2), n: c.name }))}
    />
  );
}
