"use client";

import { useEffect, useState, useTransition } from "react";
import { Globe, Loader2 } from "lucide-react";
import { disableCapport, enableCapport, readCapport } from "@/lib/mikrotik/capport-actions";

type Etat = Extract<Awaited<ReturnType<typeof readCapport>>, { success: true }>;

/**
 * Fenêtre Wi-Fi Android dans Chrome (capport, pilote MOSQUEE-ADJA). Visible du
 * superadmin seulement : l'action le refuse aux autres et le panneau se tait.
 */
export default function CapportPanel({ routerId }: { routerId: string }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [cache, setCache] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let vivant = true;
    readCapport(routerId).then((res) => {
      if (!vivant) return;
      if ("allowed" in res) return setCache(true);
      if ("error" in res) return setMsg({ ok: false, text: res.error ?? "Lecture impossible." });
      setEtat(res);
    });
    return () => {
      vivant = false;
    };
  }, [routerId]);

  if (cache) return null;

  function agir(activer: boolean) {
    setMsg(null);
    start(async () => {
      const res = await (activer ? enableCapport(routerId) : disableCapport(routerId));
      if ("allowed" in res) return;
      if ("error" in res) return setMsg({ ok: false, text: res.error ?? "Échec." });
      setEtat((e) => (e ? { ...e, active: res.active, partial: false } : e));
      setMsg({
        ok: res.echecs.length === 0,
        text:
          `${res.faits.length} réglage(s) appliqué(s)` +
          (res.echecs.length ? `, ${res.echecs.length} en échec : ${res.echecs[0]}` : ".") +
          (res.active ? " Capport actif." : " Capport inactif."),
      });
    });
  }

  return (
    <section className="mb-6 border border-line bg-paper p-5 rounded-xl">
      <div className="flex items-center gap-2">
        <Globe className="h-4.5 w-4.5 text-ink" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-ink">Fenêtre Wi-Fi dans Chrome (Android)</h2>
      </div>
      <p className="mt-1.5 text-sm leading-6 text-ink-soft">
        Option DHCP 114 + API Captive Portal : sur Android 12+ récent, la page de connexion s&apos;ouvre dans un
        onglet Chrome, où les apps Wave, MoMo et Max it s&apos;ouvrent au tap. Pilote MOSQUEE-ADJA. Retrait
        complet en un clic.
      </p>
      {etat && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className={`text-sm font-bold ${etat.active ? "text-ok" : etat.partial ? "text-warn" : "text-ink-soft"}`}>
            {etat.active ? "Actif" : etat.partial ? "Partiel (à reposer ou retirer)" : "Inactif"}
            {etat.networks.length ? ` — réseau ${etat.networks.join(", ")}` : " — aucun réseau DHCP du hotspot"}
          </span>
          {!etat.active && (
            <button
              type="button"
              disabled={pending || !etat.v7 || etat.networks.length === 0}
              onClick={() => agir(true)}
              className="btn btn-md btn-primary inline-flex items-center gap-2"
            >
              {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Activer
            </button>
          )}
          {(etat.active || etat.partial) && (
            <button
              type="button"
              disabled={pending}
              onClick={() => agir(false)}
              className="btn btn-md btn-secondary inline-flex items-center gap-2"
            >
              {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Retirer
            </button>
          )}
          {!etat.v7 && <span className="text-sm text-warn">RouterOS 7 requis.</span>}
        </div>
      )}
      {msg && (
        <p role="status" className={`mt-3 text-sm ${msg.ok ? "text-ok" : "text-err"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
