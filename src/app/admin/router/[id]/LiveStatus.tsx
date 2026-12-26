"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import { plainError } from "@/lib/atelier/assistant";
import { getRouterResources } from "@/lib/mikrotik/router-resources";
import type { RouterService } from "@/lib/mikrotik/router-services";
import { checkRouterServices } from "@/lib/mikrotik/service-check";
import { useTr } from "@/lib/i18n/phrases/client";
import type { Tr } from "@/lib/i18n/phrases/translate";

type Live = { cpu: number | null; memory: number | null; storage: number | null; freeStorage: number; version: string; uptime: string };

const used = (free: string, total: string) => (Number(total) > 0 ? Math.round((1 - Number(free) / Number(total)) * 100) : null);
const clock = (tr: Tr, at: number) => new Intl.DateTimeFormat(tr.locale, { hour: "2-digit", minute: "2-digit" }).format(at);

/** Une jauge dit son état en toutes lettres : la couleur ne fait qu'accélérer. */
function Gauge({ label, value, detail }: { label: string; value: number | null; detail?: string }) {
  const tr = useTr();
  const level = value === null ? null : value >= 85 ? tr("Critique") : value >= 65 ? tr("Chargé") : tr("Normal");
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-ink">{tr(label)}</span>
        <span className="tabular-nums text-ink-soft">
          {level && <span className={level === "Critique" ? "font-semibold text-err" : level === "Chargé" ? "font-semibold text-warn" : ""}>{level} · </span>}
          <span className="font-semibold text-ink">{value === null ? tr("Non lu") : `${value} %`}</span>
        </span>
      </div>
      <div
        role="meter"
        aria-label={tr(label)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? 0}
        aria-valuetext={value === null ? tr("Non lu") : `${value} %`}
        className="mt-2 h-2 overflow-hidden rounded-full bg-clay"
      >
        <span className={`block h-full rounded-full ${level === "Critique" ? "bg-err" : level === "Chargé" ? "bg-warn" : "bg-slate-deep"}`} style={{ width: `${value ?? 0}%` }} />
      </div>
      {detail && <p className="mt-1 text-[13px] text-ink-soft">{tr(detail)}</p>}
    </div>
  );
}

function CopyAddress({ value }: { value: string }) {
  const tr = useTr();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={tr("Copier l’adresse {0}", [value])}
      onClick={() => navigator.clipboard.writeText(value).then(() => setDone(true), () => {})}
      className="btn btn-sm btn-outline"
    >
      {done ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
      <span aria-live="polite">{done ? tr("Copiée") : tr("Copier")}</span>
    </button>
  );
}

/**
 * L'état du moment, lu sur le routeur lui-même. La page s'ouvre avec le dernier
 * relevé enregistré, puis se corrige : rien n'attend le routeur pour s'afficher.
 */
export default function LiveStatus({
  routerId,
  online,
  cpu,
  memory,
  numbers,
  tunnel,
  services,
  canManage,
}: {
  routerId: string;
  online: boolean;
  cpu: number | null;
  memory: number | null;
  /** `live` : la mesure du direct remplace la valeur enregistrée. */
  numbers: { label: string; value: string; live?: "version" | "uptime" }[];
  tunnel: string | null;
  services: RouterService[];
  canManage: boolean;
}) {
  const tr = useTr();
  const [live, setLive] = useState<Live | null>(null);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [at, setAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(online);

  useEffect(() => {
    if (!online) return;
    let gone = false;
    Promise.all([getRouterResources(routerId), checkRouterServices(routerId)])
      .then(([res, doors]) => {
        if (gone) return;
        const r = "resources" in res ? res.resources : undefined;
        if (r) {
          setLive({
            cpu: r.cpuLoad === "" ? null : Number(r.cpuLoad),
            memory: used(r.freeMemory, r.totalMemory),
            storage: used(r.freeHddSpace, r.totalHddSpace),
            freeStorage: Number(r.freeHddSpace) / 1_048_576,
            version: r.version.split(" ")[0],
            uptime: r.uptime.replace(/(\d+)w/, (_, w) => `${w} ${tr("sem.")} `).replace(/(\d+)d/, `$1 ${tr("j")} `).replace(/(\d+)h/, "$1 h ").replace(/(\d+)m/, "$1 min").replace(/\d+s$/, "") || tr("Moins d’une minute"),
          });
        }
        setError(r ? null : plainError("error" in res ? (res.error ?? null) : null));
        if ("answers" in doors && doors.answers) setAnswers(doors.answers);
        setAt(Date.now());
      })
      .catch(() => !gone && setError(tr("La lecture a échoué. Réessayez.")))
      .finally(() => !gone && setBusy(false));
    return () => {
      gone = true;
    };
  }, [routerId, online, round, tr]);

  const doorState = (s: RouterService) =>
    !s.address ? { text: tr("Fermé"), dot: "bg-line-strong" }
    : !online ? { text: tr("Routeur hors ligne"), dot: "bg-err" }
    : !(s.id in answers) ? { text: busy ? tr("Vérification") : tr("Ouvert, non vérifié"), dot: "bg-line-strong" }
    : answers[s.id] ? { text: tr("Répond"), dot: "bg-ok" }
    : { text: tr("Ouvert mais ne répond pas"), dot: "bg-err" };

  return (
    <section aria-labelledby="etat-titre" className="mt-8 rounded-2xl border border-line bg-paper">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 md:px-6">
        <h2 id="etat-titre" className="text-base font-semibold text-ink">{tr("État du moment")}</h2>
        <div className="flex items-center gap-3 text-[13px] text-ink-soft">
          <span role="status">{!online ? tr("Dernier relevé connu") : busy ? tr("Lecture du routeur") : at ? tr("Vérifié à {0}", [clock(tr, at)]) : ""}</span>
          <Button size="sm" variant="outline" disabled={!online || busy} onClick={() => { setBusy(true); setRound(round + 1); }}>
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${busy ? "animate-spin motion-reduce:animate-none" : ""}`} />
            {tr("Vérifier maintenant")}
          </Button>
        </div>
      </div>
      {error && <p role="alert" className="border-b border-line bg-err-soft px-5 py-3 text-sm text-err md:px-6">{tr(error)}</p>}

      <div className="grid lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-5 px-5 py-6 md:px-6">
          <Gauge label={tr("Processeur")} value={live?.cpu ?? cpu} />
          <Gauge label={tr("Mémoire")} value={live?.memory ?? memory} />
          <Gauge label={tr("Stockage")} value={live?.storage ?? null} detail={live ? tr("{0} Mo libres", [live.freeStorage.toFixed(live.freeStorage < 10 ? 1 : 0)]) : undefined} />
        </div>

        <div className="border-t border-line px-5 py-5 md:px-6 lg:border-l lg:border-t-0">
          <h3 className="text-[15px] font-semibold text-ink">{tr("Accès au routeur")}</h3>
          <ul className="mt-2 divide-y divide-line">
            {tunnel && (
              <li className="flex min-h-14 items-center gap-3 py-2">
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-ok" : "bg-err"}`} />
                <span className="min-w-0 flex-1 text-sm"><span className="font-medium text-ink">{tunnel}</span><span className="block text-[13px] text-ink-soft">{online ? tr("Monté") : tr("Coupé")}</span></span>
              </li>
            )}
            {services.map((s) => {
              const state = doorState(s);
              return (
                <li key={s.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2">
                  <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${state.dot}`} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium text-ink">{tr(s.label)}</span>
                    <span className="block text-[13px] text-ink-soft">{tr(s.use)}</span>
                    <span className="block text-[13px] text-ink-soft">
                      {tr(state.text)}
                      {s.until && tr(", jusqu’au {0}", [new Intl.DateTimeFormat(tr.locale, { dateStyle: "medium" }).format(s.until)])}
                    </span>
                    {s.address && !s.url && <span className="block truncate text-[13px] text-ink">{s.address}</span>}
                  </span>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline">{tr("Ouvrir")}<ExternalLink aria-hidden="true" className="h-4 w-4" /></a>
                  ) : s.address ? (
                    <CopyAddress value={s.address} />
                  ) : canManage && (
                    <Link href={`/admin/remote-access/${routerId}`} className="btn btn-sm btn-ghost" aria-label={tr("Ouvrir un accès {0}", [s.label])}>{tr("Activer")}</Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-3 md:px-6 lg:grid-cols-5">
        {numbers.map((n) => (
          <div key={n.label}>
            <dt className="text-[13px] text-ink-soft">{tr(n.label)}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{(n.live && live?.[n.live]) || n.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
