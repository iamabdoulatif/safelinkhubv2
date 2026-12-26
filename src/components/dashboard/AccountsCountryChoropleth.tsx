"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection, Geometry } from "geojson";
import type { Map as LeafletMap, GeoJSON as LeafletGeoJSON } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CountryRow } from "@/lib/dashboard/geography";
import { colorBucket, countryMetrics, totalAccounts } from "@/lib/dashboard/choropleth";

type Labels = {
  title: string;
  total: string;
  subtitle: string;
  mapLabel: string;
  loading: string;
  error: string;
  legend: string;
  none: string;
  low: string;
  medium: string;
  high: string;
  veryHigh: string;
  noAccounts: string;
  selected: string;
  summary: string;
  unknown: string;
};
type Props = { countries: CountryRow[]; labels: Labels };
type FeatureProperties = { ISO_A2?: string; name?: string };
type WorldGeoJson = FeatureCollection<Geometry, FeatureProperties>;

// Rampe de la grille des ventes : du vert-gris pâle au vert profond.
const COLORS = ["#ECEEE8", "#C9E2A6", "#7FBF6A", "#2E7D4F", "#102F20"] as const;

function percent(share: number) {
  return `${Math.round(share * 100)} %`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character] ?? character);
}

function interpolate(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

export default function AccountsCountryChoropleth({ countries, labels }: Props) {
  const mapNode = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LeafletGeoJSON | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [selectedIso2, setSelectedIso2] = useState<string | null>(null);
  const maxAccounts = Math.max(0, ...countries.filter((c) => c.iso2).map((c) => c.accounts));
  const total = totalAccounts(countries);
  const selected = selectedIso2 ? countryMetrics(countries, selectedIso2) : undefined;
  const summary = useMemo(() => countries.filter((country) => country.iso2).slice(0, 8), [countries]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!mapNode.current) return;
      try {
        const [{ default: L }, response] = await Promise.all([
          import("leaflet"),
          fetch("/maps/world-countries.geojson"),
        ]);
        if (!response.ok) throw new Error("GeoJSON unavailable");
        const geo = (await response.json()) as WorldGeoJson;
        if (cancelled || !mapNode.current) return;
        const map = L.map(mapNode.current, { zoomControl: true, attributionControl: false, minZoom: 1, maxZoom: 4, worldCopyJump: true }).setView([16, 0], 1.35);
        const layer = L.geoJSON(geo, {
          style: (feature) => {
            const iso2 = feature?.properties?.ISO_A2 ?? "";
            const metric = countryMetrics(countries, iso2);
            return { color: "#FFFFFF", weight: 0.7, fillColor: COLORS[colorBucket(metric?.accounts ?? 0, maxAccounts)], fillOpacity: 0.9 };
          },
          onEachFeature: (feature, countryLayer) => {
            const iso2 = feature.properties?.ISO_A2 ?? "";
            const metric = countryMetrics(countries, iso2);
            const label = metric?.label ?? feature.properties?.name ?? "Pays";
            countryLayer.bindTooltip(`<strong>${escapeHtml(label)}</strong><br>${metric ? escapeHtml(interpolate(labels.selected, { label, accounts: metric.accounts, share: Math.round(metric.share * 100) })) : escapeHtml(labels.noAccounts)}`, { sticky: true, className: "sfl-map-tooltip" });
            countryLayer.on({
              mouseover: (event) => event.target.setStyle({ color: "#080B09", weight: 1.4 }),
              mouseout: (event) => layer.resetStyle(event.target),
              click: () => { if (iso2) setSelectedIso2(iso2); },
            });
          },
        }).addTo(map);
        mapRef.current = map;
        layerRef.current = layer;
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    }
    void load();
    return () => {
      cancelled = true;
      layerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [countries, labels, maxAccounts]);

  return (
    <section className="rounded-xl border border-line bg-paper p-5" aria-labelledby="accounts-map-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="accounts-map-title" className="text-base font-semibold text-ink">{labels.title}</h2>
          <p className="mt-1 text-xs text-ink-soft">{labels.subtitle}</p>
        </div>
        <span className="text-xs text-ink-soft">{interpolate(labels.total, { n: total })}</span>
      </div>
      <div className="mt-4 isolate overflow-hidden rounded-lg border border-line bg-slate-deep">
        <div ref={mapNode} className={`sfl-account-map ${state === "loading" ? "sfl-account-map-loading" : ""}`} aria-label={labels.mapLabel} />
        {state === "loading" && <p className="px-4 py-2 text-center text-xs text-paper/80">{labels.loading}</p>}
        {state === "error" && <p role="alert" className="border-t border-err bg-err-soft px-4 py-2 text-xs text-err">{labels.error}</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-ink-soft" aria-label={labels.legend}>
        <span className="font-semibold text-ink">{labels.legend}</span>
        {COLORS.map((color, index) => <span key={color} className="inline-flex items-center gap-1"><i aria-hidden="true" className="h-3 w-3 border border-line-soft" style={{ backgroundColor: color }} />{[labels.none, labels.low, labels.medium, labels.high, labels.veryHigh][index]}</span>)}
      </div>
      {selected && <p className="mt-3 border-l-2 border-brand bg-clay px-3 py-2 text-sm text-ink">{interpolate(labels.selected, { label: selected.label, accounts: selected.accounts, share: Math.round(selected.share * 100) })}</p>}
      <ul className="mt-4 grid gap-x-6 gap-y-1 border-t border-line-soft pt-3 text-xs text-ink-soft sm:grid-cols-2" aria-label={labels.summary}>
        {summary.map((country) => <li key={country.iso2} className="flex justify-between gap-3"><span>{country.flag} {country.label}</span><span className="font-semibold tabular-nums text-ink">{country.accounts} · {percent(country.share)}</span></li>)}
        {countries.filter((country) => !country.iso2).map((country) => <li key="unknown" className="flex justify-between gap-3 italic"><span>— {country.label || labels.unknown}</span><span className="font-semibold tabular-nums not-italic text-ink">{country.accounts} · {percent(country.share)}</span></li>)}
      </ul>
    </section>
  );
}
