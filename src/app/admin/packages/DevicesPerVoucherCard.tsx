"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, CircleAlert, Smartphone } from "lucide-react";
import {
  setDevicesPerVoucher,
  applyDevicesPerVoucher,
  listRouterForfaits,
  type RouterForfait,
} from "@/lib/org/devices-per-voucher-actions";
import { devicesForProfile, type RouterDevices } from "@/lib/org/devices-rules";

function puce(active: boolean) {
  return `inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
    active ? "border-ink bg-brand/20 font-bold text-ink" : "border-line-soft text-ink hover:bg-clay"
  }`;
}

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
  // Forfaits cochés ; null = tous.
  const [choix, setChoix] = useState<string[] | null>(null);
  // Forfaits lus sur les routeurs ; "erreur" = routeur injoignable.
  const [lus, setLus] = useState<Record<string, RouterForfait[] | "erreur">>({});
  const [value, setValue] = useState(String(initial));
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const n = Math.max(1, Math.min(100, Math.floor(Number(value)) || 1));
  const toutLeParc = !routerId && choix === null;
  const dirty = n !== saved;
  const particuliers = routers.filter((r) => r.devices).length;

  const lu = lus[routerId];
  const surRouteur = Array.isArray(lu) ? lu : [];
  const reglage = routers.find((r) => r.id === routerId)?.devices;
  const liste = [...new Set([...(forfaits[routerId] ?? []), ...surRouteur.map((f) => f.name)])].map(
    (nom) => ({
      nom,
      appareils:
        surRouteur.find((f) => f.name === nom)?.devices ?? devicesForProfile(reglage, nom, saved),
    }),
  );

  // Un routeur choisi n'a AUCUN forfait coché : rien ne part sans un choix clair.
  async function viserRouteur(id: string) {
    setRouterId(id);
    setChoix(id ? [] : null);
    setMsg(null);
    if (!id || Array.isArray(lus[id])) return;
    setLus((avant) => {
      const suite = { ...avant };
      delete suite[id];
      return suite;
    });
    const r = await listRouterForfaits(id).catch(() => ({ error: "" }));
    setLus((avant) => ({ ...avant, [id]: "error" in r ? "erreur" : r.forfaits }));
  }

  function cocher(nom: string) {
    setMsg(null);
    setChoix((avant) =>
      avant?.includes(nom) ? avant.filter((f) => f !== nom) : [...(avant ?? []), nom],
    );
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
      const r = await applyDevicesPerVoucher({ value: n, routerId, forfaits: choix ?? undefined });
      if ("error" in r) return setMsg({ ok: false, text: r.error });
      if (toutLeParc) setSaved(r.value);
      const injoignables = r.offline + r.failed.length;
      const parts = [`${r.routersUpdated} routeur${r.routersUpdated > 1 ? "s" : ""} mis à jour`];
      if (choix && r.profilesUpdated === 0 && injoignables === 0) {
        parts[0] = "pas encore sur le routeur, ce sera réglé dès la première vente";
      }
      if (injoignables > 0) {
        parts.push(
          `${injoignables} injoignable${injoignables > 1 ? "s" : ""} (réglage gardé, à réappliquer)`,
        );
      }
      setMsg({
        ok: r.failed.length === 0,
        text: `${r.value} appareil${r.value > 1 ? "s" : ""} par code pour ${
          choix ? choix.join(", ") : "tous les forfaits"
        } : ${parts.join(", ")}.`,
      });
      // Les nombres affichés suivent ce qui vient d'être posé.
      setLus((avant) => {
        const ici = avant[routerId];
        if (!routerId) return {};
        if (!Array.isArray(ici)) return avant;
        return {
          [routerId]: ici.map((f) =>
            r.failed.length === 0 && (!choix || choix.includes(f.name))
              ? { ...f, devices: r.value }
              : f,
          ),
        };
      });
    });
  }

  return (
    <section className="mt-6 rounded-xl border border-line bg-paper p-4 sm:p-6">
      <div className="flex items-start gap-2.5">
        <Smartphone aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
        <div>
          <h2 className="font-display text-lg font-bold text-ink">Appareils par code</h2>
          <p className="mt-1 max-w-prose text-sm leading-6 text-ink-soft">
            Nombre de téléphones qui peuvent utiliser <strong>le même code</strong> en même
            temps. <strong>1</strong> = un seul appareil par code (anti-partage). Choisissez un routeur,
            puis cochez les forfaits à régler.
          </p>
        </div>
      </div>

      <select
        aria-label="Routeur"
        value={routerId}
        onChange={(e) => viserRouteur(e.target.value)}
        disabled={pending}
        className="mt-4 w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-sm text-ink sm:w-auto sm:max-w-72"
      >
        <option value="">Tous mes routeurs</option>
        {routers.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>

      <fieldset className="mt-4" disabled={pending}>
        <legend className="text-sm font-bold text-ink">Forfaits à régler</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <label className={puce(choix === null)}>
            <input
              type="checkbox"
              checked={choix === null}
              onChange={() => {
                setMsg(null);
                setChoix(choix === null ? [] : null);
              }}
              className="accent-ink"
            />
            Tous les forfaits
          </label>
          {liste.map(({ nom, appareils }) => (
            <label key={nom} className={puce(choix?.includes(nom) ?? false)}>
              <input
                type="checkbox"
                checked={choix?.includes(nom) ?? false}
                onChange={() => cocher(nom)}
                className="accent-ink"
              />
              {nom}
              {routerId ? (
                <span className="text-xs font-normal text-ink-soft">
                  {appareils} appareil{appareils > 1 ? "s" : ""}
                </span>
              ) : null}
            </label>
          ))}
        </div>
        {routerId && lu === undefined ? (
          <p className="mt-2 text-xs text-ink-soft">Lecture des forfaits du routeur…</p>
        ) : null}
        {lu === "erreur" ? (
          <p className="mt-2 text-xs text-warn">
            Routeur injoignable : seuls ses forfaits enregistrés ici sont proposés.
          </p>
        ) : null}
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center gap-3">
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
          disabled={pending || choix?.length === 0}
          className="border border-line bg-brand px-3 py-1.5 text-sm font-bold text-slate-deep transition-colors duration-150 hover:opacity-90 disabled:opacity-50 rounded-lg"
        >
          {pending
            ? "…"
            : toutLeParc
              ? "Appliquer à mes routeurs"
              : choix?.length === 0
                ? "Cochez un forfait"
                : "Appliquer"}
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
