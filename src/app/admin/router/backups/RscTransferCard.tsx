"use client";

/**
 * Transfert sélectif depuis un export `.rsc`.
 *
 * CARTE À PART, et pas une option de la restauration `.backup` : les deux
 * gestes n'ont ni le même effet ni le même risque. Une restauration binaire
 * remplace TOUTE la configuration du routeur — elle ne vaut que sur le même
 * équipement. Le transfert, lui, n'emporte que les tickets, profils,
 * schedulers, pool et recettes, et ne touche pas au réseau du routeur
 * d'accueil. Les fondre dans un même formulaire inviterait à confondre une
 * opération réversible avec une opération qui ne l'est pas.
 */

import { useEffect, useRef, useState, useTransition, type ChangeEvent } from "react";
import { AlertTriangle, ArrowRightLeft, Check, Loader2 } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { Field, Select } from "@/components/ui/Field";
import { planifierTransfertRsc, demarrerTransfertRscJob } from "@/lib/mikrotik/rsc-transfer-actions";
import { getRestoreJob } from "@/lib/mikrotik/backup-actions";
import FilePicker from "./FilePicker";

type RouterRow = { id: string; name: string; status: string };
type Cible = { poolName: string; poolRanges: string; hotspotServer: string; hotspotBridge: string };
type Resume = { section: string; retenues: number }[];

const LIBELLES: Record<string, string> = {
  "/ip pool": "Pool d’adresses",
  "/ip hotspot user profile": "Profils (durées et tarifs)",
  "/ip hotspot user": "Tickets",
  "/system scheduler": "Schedulers d’expiration",
  "/system script": "Historique des ventes",
};

export default function RscTransferCard({ routers }: { routers: RouterRow[] }) {
  const [rsc, setRsc] = useState<string | null>(null);
  const [nomFichier, setNomFichier] = useState("");
  const [cibleId, setCibleId] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ resume: Resume; ecartees: string[]; cible: Cible; total: number } | null>(null);
  const [bilan, setBilan] = useState<{ posees: number; echecs: { commande: string; raison: string }[] } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [avancement, setAvancement] = useState<{ posees: number; total: number } | null>(null);
  const [occupe, demarrer] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const enLigne = routers.filter((r) => r.status === "online");

  async function choisirFichier(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErreur(null);
    setPlan(null);
    setBilan(null);
    const texte = await f.text();
    /* Le contrôle du format vit côté serveur, sur la signature du fichier —
       ici on ne fait que lire. Un `.backup` déposé par erreur recevra le
       message qui explique comment obtenir un export texte. */
    setRsc(texte);
    setNomFichier(f.name);
  }

  function apercu() {
    if (!rsc || !cibleId) return;
    setErreur(null);
    setBilan(null);
    demarrer(async () => {
      const r = await planifierTransfertRsc(cibleId, rsc);
      if ("error" in r && r.error) {
        setErreur(r.error);
        setPlan(null);
        return;
      }
      if (r.success && r.resume && r.ecartees && r.cible) {
        setPlan({ resume: r.resume, ecartees: r.ecartees, cible: r.cible, total: r.total ?? 0 });
      }
    });
  }

  function appliquer() {
    if (!rsc || !cibleId) return;
    setErreur(null);
    setBilan(null);
    setAvancement({ posees: 0, total: plan?.total ?? 0 });
    demarrer(async () => {
      const r = await demarrerTransfertRscJob(cibleId, rsc);
      if ("error" in r && r.error) {
        setErreur(r.error);
        setAvancement(null);
        return;
      }
      if (r.success) setJobId(r.jobId); // déclenche le sondage ci-dessous
    });
  }

  // Sondage du job de transfert : chaque requête est brève (bien en deçà des
  // ~100 s de Cloudflare), donc un transfert de plusieurs minutes tient. Le
  // travail vit côté serveur (after()) — fermer l'onglet ne l'arrête pas.
  useEffect(() => {
    if (!jobId) return;
    let vivant = true;
    let timer: ReturnType<typeof setTimeout>;
    const sonder = async () => {
      const r = await getRestoreJob(jobId);
      if (!vivant) return;
      if (!("success" in r) || !r.success) {
        setErreur(("error" in r && r.error) || "Suivi du transfert indisponible.");
        setJobId(null);
        setAvancement(null);
        return;
      }
      if (r.stale) {
        setErreur("Le transfert semble interrompu (serveur redémarré ?). Relancez-le.");
        setJobId(null);
        setAvancement(null);
        return;
      }
      const p = (r.progress ?? {}) as {
        posees?: number;
        total?: number;
        echecs?: { commande: string; raison: string }[];
      };
      if (r.status === "running") {
        setAvancement({ posees: p.posees ?? 0, total: p.total ?? 0 });
        timer = setTimeout(sonder, 1500);
        return;
      }
      if (r.status === "done") {
        setBilan({ posees: p.posees ?? 0, echecs: p.echecs ?? [] });
        setAvancement(null);
        setJobId(null);
        return;
      }
      setErreur(r.error || "Transfert échoué.");
      setAvancement(null);
      setJobId(null);
    };
    sonder();
    return () => {
      vivant = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  const enCours = occupe || !!jobId;
  const part = avancement?.total ? Math.min(100, Math.round((avancement.posees / avancement.total) * 100)) : 0;

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm leading-6 text-ink-soft">
        Sur l’ancien MikroTik, lancez <code className="rounded bg-clay px-1.5 py-0.5 text-ink">/export file=transfert</code>, puis
        déposez le fichier ici. Seuls les tickets, profils, schedulers, pool et l’historique des ventes sont repris, adaptés au
        routeur d’accueil. Son réseau (tunnel, clés, bridge, pare-feu) n’est pas touché.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <FilePicker label={rsc ? "Changer de fichier" : "Choisir un fichier .rsc"} accept=".rsc,.txt,.backup,text/plain" onChange={choisirFichier} inputRef={fileRef} />
        {nomFichier && <span className="min-w-0 truncate text-sm font-medium text-ink">{nomFichier}</span>}
      </div>

      {/* Seuls les routeurs EN LIGNE sont proposés : le plan se construit en
          lisant le pool et le serveur hotspot sur l'appareil. */}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Field
          id="rsc-cible"
          label="Routeur d’accueil"
          error={enLigne.length === 0 ? "Aucun routeur en ligne : le transfert lit le routeur d’accueil." : undefined}
        >
          <Select
            value={cibleId}
            onChange={(e) => {
              setCibleId(e.target.value);
              setPlan(null);
              setBilan(null);
            }}
          >
            <option value="">Choisir…</option>
            {enLigne.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <button type="button" onClick={apercu} disabled={!rsc || !cibleId || enCours} className="btn btn-md btn-outline">
          {occupe && !plan && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          Voir ce qui sera transféré
        </button>
      </div>

      {erreur && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-err-soft px-3 py-2 text-sm leading-6 text-ink">
          <AlertTriangle aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-err" />
          {erreur}
        </p>
      )}

      {plan && !bilan && (
        <section className="rounded-xl border border-line p-4">
          <h3 className="text-sm font-semibold text-ink">
            Ce qui sera posé <span className="font-normal tabular-nums text-ink-soft">{plan.total} éléments</span>
          </h3>
          <ul role="list" className="mt-2 divide-y divide-line-soft text-sm">
            {plan.resume.map((r) => (
              <li key={r.section} className="flex justify-between gap-4 py-2 text-ink">
                <span>{LIBELLES[r.section] ?? r.section}</span>
                <span className="font-semibold tabular-nums">{r.retenues}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] leading-5 text-ink-soft">
            Adapté au routeur d’accueil : pool {plan.cible.poolName} ({plan.cible.poolRanges}), serveur {plan.cible.hotspotServer} sur
            le bridge {plan.cible.hotspotBridge}.
          </p>
          <details className="mt-3">
            <summary className="min-h-10 cursor-pointer content-center text-[13px] font-medium text-ink">
              {plan.ecartees.length} sections écartées : tunnel, bridges, pare-feu…
            </summary>
            <p className="mt-1 font-mono text-xs leading-5 text-ink-soft [overflow-wrap:anywhere]">{plan.ecartees.join(" · ")}</p>
          </details>

          <button type="button" onClick={appliquer} disabled={enCours} className="btn btn-md btn-primary mt-4 max-sm:w-full">
            {enCours ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <ArrowRightLeft aria-hidden="true" className="h-4 w-4" />}
            {jobId ? "Transfert en cours…" : "Transférer sur ce routeur"}
          </button>

          {avancement && (
            <div className="mt-4">
              <p className="flex justify-between text-[13px] text-ink-soft">
                <span>Le transfert continue même si vous quittez la page.</span>
                <span className="tabular-nums text-ink">
                  {avancement.posees}
                  {avancement.total ? ` / ${avancement.total}` : ""}
                </span>
              </p>
              {avancement.total > 0 && (
                <div role="progressbar" aria-label="Transfert" aria-valuenow={part} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-info transition-[width]" style={{ width: `${part}%` }} />
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {bilan && (
        <section role="status" className="rounded-xl border border-line p-4">
          <Badge tone="ok" icon={Check}>{bilan.posees} éléments posés</Badge>
          {bilan.echecs.length > 0 ? (
            <>
              {/* Les refus sont NOMMÉS : un `/import` se serait arrêté au
                  premier sans dire lequel, laissant le reste en plan. */}
              <h3 className="mt-3 text-sm font-semibold text-ink">{bilan.echecs.length} refusés par RouterOS</h3>
              <ul className="mt-1 space-y-1 font-mono text-xs leading-5 text-ink-soft [overflow-wrap:anywhere]">
                {bilan.echecs.slice(0, 8).map((e, i) => (
                  <li key={i}>
                    {e.commande} : {e.raison}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-sm leading-6 text-ink-soft">
              Aucun refus. Vérifiez dans MikHmon que les tickets, les rapports et le revenu s’affichent.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
