import Link from "next/link";
import { isConfiguringRouter } from "../router/router-portfolio";
import RouterLockButton from "@/components/RouterLockButton";
import type { OrganizationFocus } from "./organization-focus";

function pluralize(count: number, singular: string, plural: string) {
  return count === 1 ? singular : plural;
}

function routerStatus(status: string) {
  if (status === "online") return { label: "En ligne", dot: "bg-ok" };
  if (isConfiguringRouter(status)) return { label: "En configuration", dot: "bg-warn" };
  return { label: "Hors ligne", dot: "bg-err" };
}

/** Les routeurs de l'organisation ciblée, sous la liste de ses membres. */
export function OrganizationFocusPanel({ focus }: { focus: OrganizationFocus }) {
  const { total, online, configuring, offline } = focus.routerCounts;
  return (
    <section className="mt-8" aria-label={`Routeurs de ${focus.name}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Routeurs de l’organisation</h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            {[
              `${total} ${pluralize(total, "routeur", "routeurs")}`,
              online > 0 && `${online} en ligne`,
              configuring > 0 && `${configuring} en configuration`,
              offline > 0 && `${offline} hors ligne`,
            ].filter(Boolean).join(" · ")}
          </p>
        </div>
        {focus.routerTableHref && (
          <Link href={focus.routerTableHref} className="btn btn-sm btn-outline">Voir la table technique</Link>
        )}
      </div>

      {focus.routers.length === 0 ? (
        <p className="mt-3 rounded-xl border border-line bg-paper px-4 py-6 text-center text-sm text-ink-soft">
          Aucun routeur n’est encore rattaché à cette organisation.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-paper">
          {focus.routers.map((router) => {
            const status = routerStatus(router.status);
            return (
              <li key={router.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${status.dot}`} />
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink [overflow-wrap:anywhere]">{router.name}</p>
                    <p className="text-[13px] leading-5 text-ink-soft">
                      {status.label}{router.status === "online" && ` · ${router.activeUsers ?? 0} ${pluralize(router.activeUsers ?? 0, "utilisateur actif", "utilisateurs actifs")}`} · {router.model ?? "Modèle non renseigné"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/router/${router.id}`} className="btn btn-sm btn-outline">Détail</Link>
                  <RouterLockButton routerId={router.id} locked={router.locked} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
