"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import { SITE_GEO } from "@/lib/site/contact";

export type MapZone = { id: string; name: string; status: string; lat: number | null; lng: number | null };
export type MapGroup = { id: string; name: string; active: boolean; routers: MapZone[] };
export type MapDevice = {
  id: string;
  username: string;
  groupId: string | null;
  macAddress: string;
  zones: { name: string; status: "PENDING" | "SYNCED" | "ERROR"; syncedAt: string | null; error: string | null }[];
};

// Teintes de la charte (globals.css --ok / --err / --ink), en dur : Leaflet dessine en SVG hors des classes Tailwind.
const OK = "#15803D";
const ERR = "#C2410C";
const INK = "#1C1917";

const located = (z: MapZone): z is MapZone & { lat: number; lng: number } => z.lat !== null && z.lng !== null;
const hhmm = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * Carte des zones roaming : chaque routeur placé (lat/long de sa fiche), vert
 * en ligne, orange hors ligne ; les zones d'un même groupe sont reliées
 * (trait plein si les deux bouts sont en ligne, pointillé sinon). À droite,
 * les zones du groupe choisi et où chaque appareil nominatif est lié.
 *
 * Leaflet est importé DANS l'effet (il touche `window`), comme LocationMap.
 */
export default function RoamingMap({ groups, devices }: { groups: MapGroup[]; devices: MapDevice[] }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(groups[0]?.id ?? null);
  const selected = groups.find((g) => g.id === selectedId) ?? null;
  const placed = groups.flatMap((g) => g.routers).filter(located);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !host.current) return;
      const m = L.map(host.current, { center: [SITE_GEO.lat, SITE_GEO.lng], zoom: 11, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      map.current = m;
      layer.current = L.layerGroup().addTo(m);
      setTimeout(() => m.invalidateSize(), 60);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  // Redessine zones et liaisons à chaque changement de groupe choisi.
  useEffect(() => {
    if (!ready) return;
    void (async () => {
      const L = (await import("leaflet")).default;
      const m = map.current;
      const lg = layer.current;
      if (!m || !lg) return;
      lg.clearLayers();
      for (const g of groups) {
        const on = g.id === selectedId;
        // Chemin d'ouest en est : lisible sans croiser les traits sur un petit parc.
        const pts = g.routers.filter(located).sort((a, b) => a.lng - b.lng);
        for (let i = 1; i < pts.length; i++) {
          const up = pts[i - 1].status === "online" && pts[i].status === "online";
          L.polyline(
            [
              [pts[i - 1].lat, pts[i - 1].lng],
              [pts[i].lat, pts[i].lng],
            ],
            { color: up ? INK : ERR, weight: on ? 3 : 1.5, opacity: on ? 0.85 : 0.25, dashArray: up ? undefined : "6 6" },
          ).addTo(lg);
        }
        for (const z of pts) {
          L.circleMarker([z.lat, z.lng], {
            radius: on ? 9 : 6,
            color: "#fff",
            weight: 2,
            fillColor: z.status === "online" ? OK : ERR,
            fillOpacity: on ? 1 : 0.55,
          })
            .bindTooltip(`${z.name} · ${z.status === "online" ? "en ligne" : "hors ligne"}`, { permanent: on, direction: "top", offset: [0, -8] })
            .on("click", () => setSelectedId(g.id))
            .addTo(lg);
        }
      }
      const focus = (selected?.routers ?? []).filter(located);
      const target = focus.length ? focus : placed;
      if (target.length === 1) m.setView([target[0].lat, target[0].lng], 15);
      else if (target.length > 1) m.fitBounds(L.latLngBounds(target.map((z) => [z.lat, z.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
    })();
    // placed/selected dérivent de groups + selectedId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, groups, selectedId]);

  const unplaced = selected?.routers.filter((z) => !located(z)) ?? [];
  const groupDevices = devices.filter((d) => d.groupId === selectedId);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-paper">
      {/* Un seul groupe (onglet Carte de la console) : pas de sélecteur à une option. */}
      {groups.length > 1 && (
      <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3" role="group" aria-label="Groupe affiché">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={g.id === selectedId}
            onClick={() => setSelectedId(g.id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm ${
              g.id === selectedId ? "border-transparent bg-ink text-paper" : "border-line text-ink-soft hover:text-ink"
            } ${g.active ? "" : "opacity-60"}`}
          >
            {g.name}
            <span className="tabular-nums opacity-80">
              {g.routers.filter((z) => z.status === "online").length}/{g.routers.length}
            </span>
          </button>
        ))}
      </div>
      )}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative">
          {/* z-0 : les panneaux Leaflet montent à z-index 800, au-dessus des tiroirs sinon. */}
          <div ref={host} className="relative z-0 h-[420px] w-full" />
          {placed.length === 0 && (
            <p className="absolute inset-x-4 bottom-4 z-[1] rounded-lg bg-paper/95 px-3 py-2 text-sm text-ink-soft shadow-menu">
              Aucune zone n&apos;a encore de position. Placez vos routeurs depuis leur fiche pour les voir ici.
            </p>
          )}
        </div>
        <aside className="max-h-[420px] overflow-y-auto border-t border-line p-4 lg:border-l lg:border-t-0">
          {selected ? (
            <>
              <h3 className="text-sm font-semibold text-ink">Zones · {selected.name}</h3>
              <ul className="mt-2 space-y-1.5">
                {selected.routers.map((z) => (
                  <li key={z.id} className="flex items-center gap-2 text-sm text-ink">
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${z.status === "online" ? "bg-ok" : "bg-err"}`} />
                    <span className="min-w-0 flex-1 truncate">{z.name}</span>
                    {!located(z) && (
                      <Link href={`/admin/router/${z.id}`} className="text-xs text-ink-soft underline">
                        placer
                      </Link>
                    )}
                  </li>
                ))}
                {selected.routers.length === 0 && <li className="text-sm text-ink-soft">Aucune zone dans ce groupe.</li>}
              </ul>
              {unplaced.length > 0 && (
                <p className="mt-2 text-xs text-ink-soft">
                  {unplaced.length} zone{unplaced.length > 1 ? "s" : ""} sans position, absente{unplaced.length > 1 ? "s" : ""} de la carte.
                </p>
              )}

              <h3 className="mt-5 text-sm font-semibold text-ink">Appareils suivis</h3>
              {groupDevices.length === 0 ? (
                <p className="mt-2 text-sm text-ink-soft">Aucun appareil lié dans ce groupe.</p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {groupDevices.map((d) => (
                    <li key={d.id}>
                      <p className="text-sm font-medium text-ink">
                        {d.username} <span className="font-mono text-xs font-normal text-ink-soft">{d.macAddress}</span>
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-1">
                        {d.zones.map((z) => (
                          <li
                            key={z.name}
                            title={z.error ?? undefined}
                            className={`rounded-full px-2 py-0.5 text-xs ${
                              z.status === "SYNCED" ? "bg-ok-soft text-ok" : z.status === "ERROR" ? "bg-err-soft text-err" : "bg-clay text-ink-soft"
                            }`}
                          >
                            {z.name} ·{" "}
                            {z.status === "SYNCED" ? (z.syncedAt ? `lié ${hhmm(z.syncedAt)}` : "lié") : z.status === "ERROR" ? "erreur" : "en attente"}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-ink-soft">Créez un groupe pour voir ses zones sur la carte.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
