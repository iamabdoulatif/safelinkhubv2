"use client";

import { useMemo, useState, useTransition } from "react";
import { MapPin, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { setRoutersPortalGateway } from "@/lib/portal/router-gateway-actions";

type Gateway = "genius_pay" | "saspay";
const LABEL: Record<Gateway, string> = { genius_pay: "Genius Pay", saspay: "SasPay" };

export type Zone = {
  id: string;
  name: string;
  /** Passerelle choisie pour la zone (null = automatique). */
  chosen: string | null;
  /** Passerelle qui encaisse vraiment (repli compris). */
  effective: Gateway | null;
};

type Filter = "all" | Gateway | "none";

/** Options du choix de passerelle. Paystack et PawaPay n'encaissent pas
 *  (encore) au portail — ils servent aux retraits : affichés, mais grisés,
 *  pour qu'on voie pourquoi on ne peut pas les choisir. */
function GatewayOptions({ available, auto }: { available: Gateway[]; auto: Gateway | null }) {
  return (
    <>
      <option value="">Automatique{auto ? ` (${LABEL[auto]})` : ""}</option>
      {(["saspay", "genius_pay"] as const).map((g) => (
        <option key={g} value={g} disabled={!available.includes(g)}>
          {available.includes(g) ? LABEL[g] : `${LABEL[g]} (non activé)`}
        </option>
      ))}
      <option value="paystack" disabled>Paystack (retraits seulement)</option>
      <option value="pawapay" disabled>PawaPay (retraits seulement)</option>
    </>
  );
}

/**
 * « Passerelle par zone » : recherche, filtre par passerelle et changement en
 * lot (barre d'action collée en bas, lisible sur téléphone). Remplace la liste
 * d'un menu déroulant par zone, illisible au-delà d'une dizaine de zones.
 */
export default function ZoneGateways({
  zones,
  available,
  auto,
}: {
  zones: Zone[];
  available: Gateway[];
  /** Passerelle prise par « Automatique ». */
  auto: Gateway | null;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [rowSaving, setRowSaving] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c = { all: zones.length, genius_pay: 0, saspay: 0, none: 0 };
    for (const z of zones) c[z.effective ?? "none"]++;
    return c;
  }, [zones]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return zones.filter(
      (z) =>
        (filter === "all" || (z.effective ?? "none") === filter) &&
        (!q || z.name.toLowerCase().includes(q)),
    );
  }, [zones, query, filter]);

  if (zones.length === 0) return null;

  const allVisibleSelected = visible.length > 0 && visible.every((z) => selected.has(z.id));

  function toggle(id: string) {
    setMsg(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleVisible() {
    setMsg(null);
    setSelected((prev) => {
      const next = new Set(prev);
      for (const z of visible) {
        if (allVisibleSelected) next.delete(z.id);
        else next.add(z.id);
      }
      return next;
    });
  }

  /** Choix direct sur une ligne : enregistré tout de suite. */
  function setOne(z: Zone, gateway: string) {
    setMsg(null);
    setRowSaving(z.id);
    start(async () => {
      const res = await setRoutersPortalGateway([z.id], gateway);
      setRowSaving(null);
      setMsg(
        "error" in res
          ? { ok: false, text: `${z.name} : ${res.error}` }
          : { ok: true, text: `${z.name} enregistrée` },
      );
    });
  }

  function apply() {
    const ids = [...selected];
    start(async () => {
      const res = await setRoutersPortalGateway(ids, target);
      if ("error" in res) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      setSelected(new Set());
      setMsg({ ok: true, text: `${res.count} zone${res.count > 1 ? "s" : ""} mise${res.count > 1 ? "s" : ""} à jour` });
    });
  }

  const chips: { key: Filter; label: string }[] = [
    { key: "all", label: "Toutes" },
    { key: "saspay", label: "SasPay" },
    { key: "genius_pay", label: "Genius Pay" },
    ...(counts.none > 0 ? [{ key: "none" as const, label: "Sans passerelle" }] : []),
  ];

  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <MapPin aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Passerelle par zone</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Choisissez qui encaisse le portail de chaque zone, ou cochez-en plusieurs pour les changer
        d&apos;un coup. « Automatique » prend {auto ? LABEL[auto] : "la passerelle active"}. Une
        passerelle choisie mais désactivée bascule sur une passerelle active : le client peut
        toujours payer.
      </p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Chercher une zone</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher une zone"
            className="w-full pl-9"
          />
        </label>
        <div role="group" aria-label="Filtrer par passerelle" className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          <span className="shrink-0 text-xs text-ink-soft">Filtrer</span>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={filter === c.key}
              onClick={() => setFilter(c.key)}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors duration-150 ${
                filter === c.key ? "border-ink bg-clay text-ink" : "border-line bg-paper text-ink-soft hover:text-ink"
              }`}
            >
              {c.label} <span className="font-normal">{counts[c.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-line bg-paper">
        <label className="flex cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 text-sm text-ink-soft">
          <input type="checkbox" checked={allVisibleSelected} onChange={toggleVisible} className="h-4 w-4 accent-brand" />
          Tout sélectionner ({visible.length})
        </label>
        {visible.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-soft">Aucune zone ne correspond.</p>
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((z) => {
              const fallback = z.chosen && z.chosen !== z.effective;
              return (
                <li key={z.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <label className="flex min-w-0 flex-1 basis-48 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selected.has(z.id)}
                      onChange={() => toggle(z.id)}
                      className="h-4 w-4 shrink-0 accent-brand"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{z.name}</span>
                      <span className="block text-xs text-ink-soft">
                        Encaisse par {z.effective ? LABEL[z.effective] : "aucune passerelle"}
                        {fallback ? " · repli, la passerelle choisie n'est pas activée" : ""}
                      </span>
                    </span>
                  </label>
                  <Select
                    aria-label={`Passerelle de la zone ${z.name}`}
                    value={z.chosen ?? ""}
                    disabled={rowSaving === z.id}
                    onChange={(e) => setOne(z, e.target.value)}
                    className="w-full sm:w-56"
                  >
                    <GatewayOptions available={available} auto={auto} />
                  </Select>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {selected.size > 0 || msg ? (
        <div
          aria-live="polite"
          className="sticky bottom-3 z-10 mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-slate-deep px-4 py-3 text-white"
        >
          {selected.size > 0 ? (
            <>
              <span className="text-sm font-bold">
                {selected.size} zone{selected.size > 1 ? "s" : ""}
              </span>
              <Select
                aria-label="Nouvelle passerelle des zones sélectionnées"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="min-w-0 flex-1 text-ink sm:max-w-xs"
              >
                <GatewayOptions available={available} auto={auto} />
              </Select>
              <Button size="sm" onClick={apply} disabled={pending} className="w-full sm:w-auto">
                {pending ? "Enregistrement…" : "Appliquer"}
              </Button>
            </>
          ) : null}
          {msg ? <span className={`text-sm ${msg.ok ? "text-brand" : "text-err"}`}>{msg.text}</span> : null}
        </div>
      ) : null}
    </section>
  );
}
