import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { can } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { getNetworkNow } from "@/lib/dashboard/reseau";
import { getAdminDict } from "@/lib/i18n/admin";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import AtelierBoard from "./AtelierBoard";
import { boardText } from "./text";

export const metadata: Metadata = { title: "Atelier" };

export default async function AtelierPage() {
  const [session, dict] = await Promise.all([getSession(), getAdminDict()]);
  if (!session) return null;
  const t = dict.atelier;
  const network = await getNetworkNow(session.orgId, new Date(), await scopeRoutersClause(session)).catch(() => null);
  const fleet = network?.fleet ?? [];
  const offline = fleet.filter((r) => r.status === "offline" || r.status === "error");
  const pending = fleet.filter((r) => r.status === "pending" || r.status === "installing");
  const canConfigure = can(session.role, "routers");

  // Ce que l'état du parc réclame, dans l'ordre où ça coûte des ventes.
  const todo = !network || !canConfigure ? [] : [
    fleet.length === 0 && { text: t.now.first, cta: t.now.firstCta, href: "/admin/settings/router-setup?new=1" },
    offline.length > 0 && { text: t.now.offline(offline.length), cta: t.now.offlineCta, href: offline.length === 1 ? `/admin/router/${offline[0].id}?tab=diagnostic` : "/admin/router" },
    pending.length > 0 && { text: t.now.pending(pending.length), cta: t.now.pendingCta, href: `/admin/settings/router-setup?router=${pending[0].id}` },
    network.unsaved > 0 && { text: t.now.unsaved(network.unsaved), cta: t.now.unsavedCta, href: "/admin/router/backups" },
  ].filter((x) => x !== false);

  return (
    <div className="animate-fade-in-up">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{t.title}</h1>
      <p className="mt-1 text-ink-soft">{t.intro}</p>

      {canConfigure && (
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <section aria-labelledby="atelier-guide" className="console-nuit flex flex-col rounded-2xl bg-slate-deep p-5 md:p-7">
            <h2 id="atelier-guide" className="max-w-lg text-xl font-semibold tracking-tight text-ink md:text-2xl">{t.guide.title}</h2>
            <p className="mt-2 max-w-lg text-sm text-ink-soft">{t.guide.text}</p>
            {/* Le parcours réel, dans son ordre : huit étapes, l'accord en clair. Pas de citron : il dirait « vous êtes ici ». */}
            <ol className="mb-6 mt-6 grid grid-cols-4 gap-x-1.5 gap-y-4 sm:grid-cols-8">
              {t.guide.steps.map((step, i) => (
                <li key={step} className="min-w-0">
                  <span aria-hidden="true" className={`block h-1.5 rounded-full ${i === 6 ? "bg-ink" : "bg-line-strong"}`} />
                  <span className={`mt-2 block truncate text-xs ${i === 6 ? "font-semibold text-ink" : "text-ink-soft"}`}>{step}</span>
                </li>
              ))}
            </ol>
            <Link href="/admin/atelier/assistant" className={buttonClass({ className: "mt-auto self-start max-sm:w-full" })}>
              {t.guide.cta}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </section>

          <section aria-labelledby="atelier-now" className="rounded-2xl bg-info-soft p-5 md:p-6">
            <h2 id="atelier-now" className="font-semibold text-ink">{t.now.title}</h2>
            {todo.length === 0 ? (
              <p className="mt-3 text-sm text-ink">{t.now.calm}</p>
            ) : (
              <ul className="mt-2 divide-y divide-info/20">
                {todo.map((item) => (
                  <li key={item.href + item.cta}>
                    <Link href={item.href} className="group flex min-h-12 items-center justify-between gap-4 py-2.5 text-sm">
                      <span className="text-ink">{item.text}</span>
                      <span className="shrink-0 font-semibold text-info group-hover:underline">{item.cta}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <AtelierBoard role={session.role} routerCount={fleet.length} t={boardText(t)} />
    </div>
  );
}
