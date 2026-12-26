import { type CoverageState, type FleetRow, FRESH_HOURS, plural } from "./backup-fleet";

const LABELS: Record<Exclude<CoverageState, "retired">, string> = {
  fresh: "à jour",
  late: "copie en retard",
  none: "aucune copie",
};

/**
 * La réponse à la seule question qu'on se pose en arrivant : « si un routeur
 * tombe cette nuit, est-ce que je perds quelque chose ? ». Une case par
 * routeur : pleine s'il est protégé, vide sinon. La forme suffit à lire, la
 * légende est le chiffre lui-même (lime = protégés).
 */
export default function FleetCoverage({ fleet }: { fleet: FleetRow[] }) {
  const active = fleet.filter((row): row is FleetRow & { state: keyof typeof LABELS } => row.state !== "retired");
  if (active.length === 0) return null;
  const fresh = active.filter((row) => row.state === "fresh");
  const missing = active.filter((row) => row.state !== "fresh");

  return (
    <section aria-label="Couverture du parc" className="rounded-2xl bg-slate-deep p-5 text-white sm:p-6">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <p className="text-4xl font-semibold leading-none tracking-tight tabular-nums text-brand sm:text-5xl">
          {fresh.length}
          <span className="text-white"> / {active.length}</span>
        </p>
        <p className="text-[15px] leading-6">
          {missing.length === 0
            ? `Tout le parc a une copie de moins de ${FRESH_HOURS} heures.`
            : `routeurs protégés · ${plural(missing.length, "routeur")} à sauvegarder`}
        </p>
      </div>
      {/* Redit la phrase ; le nom est au survol. */}
      <div aria-hidden="true" className="mt-5 flex flex-wrap gap-1.5">
        {[...fresh, ...missing].map((row) => (
          <span
            key={row.key}
            title={`${row.name} : ${LABELS[row.state]}`}
            className={`h-7 min-w-4 max-w-16 flex-1 rounded-md ${row.state === "fresh" ? "bg-brand" : "border-2 border-white"}`}
          />
        ))}
      </div>
    </section>
  );
}
