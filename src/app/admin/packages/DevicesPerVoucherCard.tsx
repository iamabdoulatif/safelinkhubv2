"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, CircleAlert, Smartphone } from "lucide-react";
import { setDevicesPerVoucher, applyDevicesPerVoucher } from "@/lib/org/devices-per-voucher-actions";
import { devicesForProfile, type RouterDevices } from "@/lib/org/devices-rules";

export default function DevicesPerVoucherCard({
  initial,
  routers,
  forfaits,
}: {
  initial: number;
  routers: { id: string; name: string; devices: RouterDevices | null }[];
  /** Noms des forfaits par routeur ; "" = tous routeurs confondus. */
  forfaits: Record<string, string[]>;
}) {
  const [routerId, setRouterId] = useState("");
  const [forfait, setForfait] = useState("");
  const [value, setValue] = useState(String(initial));
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const n = Math.max(1, Math.min(100, Math.floor(Number(value)) || 1));
  const toutLeParc = !routerId && !forfait;
  const dirty = n !== saved;
  const particuliers = routers.filter((r) => r.devices).length;

  // Changer de cible affiche le réglage actuel de cette cible.
  function viser(nextRouter: string, nextForfait: string) {
    const f = forfaits[nextRouter]?.includes(nextForfait) ? nextForfait : "";
    setRouterId(nextRouter);
    setForfait(f);
    setMsg(null);
    const devices = routers.find((r) => r.id === nextRouter)?.devices;
    setValue(String(devicesForProfile(devices, f || "*", saved)));
  }

  function save() {
    setMsg(null);
    startTransition(async () => {
      const r = await setDevicesPerVoucher(n);
      if ("error" in r) return setMsg({ ok: false, text: r.error });
      setSaved(r.value);
      setValue(String(r.value));
      setMsg({ ok: true, text: `Enregistré : ${r.value} appareil${r.value > 1 ? "s" : ""} par code.` });
    });
  }

  function apply() {
    setMsg(null);
    startTransition(async () => {
      const r = await applyDevicesPerVoucher({ value: n, routerId, forfait });
      if ("error" in r) return setMsg({ ok: false, text: r.error });
      if (toutLeParc) setSaved(r.value);
      const parts = [
        `${r.routersUpdated} routeur${r.routersUpdated > 1 ? "s" : ""} mis à jour`,
        `${r.profilesUpdated} forfait${r.profilesUpdated > 1 ? "s" : ""}`,
      ];
      if (forfait && r.routersUpdated > 0 && r.profilesUpdated === 0) {
        parts[1] = "forfait pas encore sur le routeur, réglé dès sa première vente";
      }
      if (r.offline > 0) parts.push(`${r.offline} hors ligne (réglage gardé, à réappliquer)`);
      if (r.failed.length > 0) parts.push(`${r.failed.length} en échec`);
      setMsg({
        ok: r.failed.length === 0,
        text: `${r.value} appareil${r.value > 1 ? "s" : ""}/code appliqué — ${parts.join(", ")}.`,
      });
    });
  }

  return (
    <section className="mt-6 rounded-xl border border-line bg-paper p-4 sm:p-6">
      <div className="flex items-start gap-2.5">
        <Smartphone aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
        <div>
          <h2 className="font-display text-lg font-bold text-ink">Appareils par code</h2>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            Nombre de téléphones qui peuvent utiliser <strong>le même code</strong> en même
            temps. <strong>1</strong> = un seul appareil par code (anti-partage). Choisissez un routeur
            et un forfait pour ne régler que ceux-là.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select
          aria-label="Routeur"
          value={routerId}
          onChange={(e) => viser(e.target.value, forfait)}
          disabled={pending}
          className="w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-sm text-ink sm:w-auto sm:max-w-56"
        >
          <option value="">Tous mes routeurs</option>
          {routers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Forfait"
          value={forfait}
          onChange={(e) => viser(routerId, e.target.value)}
          disabled={pending}
          className="w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-sm text-ink sm:w-auto sm:max-w-56"
        >
          <option value="">Tous les forfaits</option>
          {(forfaits[routerId] ?? []).map((nom) => (
            <option key={nom} value={nom}>
              {nom}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm font-bold text-ink">
          Appareils
          <input
            type="number"
            min={1}
            max={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={pending}
            className="w-20 border border-line bg-paper px-3 py-1.5 text-sm text-ink rounded-lg"
          />
        </label>
        {toutLeParc ? (
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty}
            className="border border-line px-3 py-1.5 text-sm font-bold text-ink-soft transition-colors duration-150 hover:bg-clay hover:text-ink disabled:opacity-50 rounded-lg"
          >
            Enregistrer
          </button>
        ) : null}
        <button
          type="button"
          onClick={apply}
          disabled={pending}
          className="border border-line bg-brand px-3 py-1.5 text-sm font-bold text-slate-deep transition-colors duration-150 hover:opacity-90 disabled:opacity-50 rounded-lg"
        >
          {pending ? "…" : toutLeParc ? "Appliquer à mes routeurs" : "Appliquer"}
        </button>
      </div>
      {toutLeParc && particuliers > 0 ? (
        <p className="mt-3 text-sm leading-6 text-ink-soft">
          {particuliers} routeur{particuliers > 1 ? "s ont" : " a"} un réglage particulier :
          « Appliquer à mes routeurs » le remplacera.
        </p>
      ) : null}

      {msg ? (
        <div
          aria-live="polite"
          className={`mt-4 flex items-start gap-2.5 border px-4 py-3 text-sm ${
            msg.ok ? "border-line bg-clay text-ink" : "border-warn bg-paper text-ink"
          }`}
        >
          {msg.ok ? (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
          ) : (
            <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          )}
          <p className="leading-6">{msg.text}</p>
        </div>
      ) : null}
    </section>
  );
}
