"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, KeyRound, Loader2, Wrench } from "lucide-react";
import RouterAdminForm from "@/app/admin/router/[id]/RouterAdminForm";
import { applyRouterFix, type RouterFixResult } from "@/components/mikrotik/apply-router-fix";
import { buttonClass } from "@/components/ui/Button";
import type { AgentCard } from "@/lib/ai/agent-card";
import { ACCES } from "@/lib/mikrotik/router-access";
import { revealRouterAccess } from "@/lib/mikrotik/router-access-actions";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";

type Acces = Extract<AgentCard, { type: "acces" }>;
type Correctif = Extract<AgentCard, { type: "correctif" }>;
type Revele = Extract<Awaited<ReturnType<typeof revealRouterAccess>>, { success: true }>;

export default function AgentCards({
  cartes,
  onNavigate,
  onAsk,
}: {
  cartes: AgentCard[];
  onNavigate: () => void;
  /** Repose une question à l'agent, pour vérifier un correctif appliqué. */
  onAsk: (question: string) => void;
}) {
  return cartes.map((c) =>
    c.type === "acces" ? (
      <CarteAcces key={`${c.routerId}${c.acces}`} carte={c} onNavigate={onNavigate} />
    ) : (
      <CarteCorrectif key={`${c.routerId}${c.correctif}`} carte={c} onNavigate={onNavigate} onAsk={onAsk} />
    ),
  );
}

function Entete({ icone: Icone, titre, carte, onNavigate }: { icone: typeof KeyRound; titre: string; carte: AgentCard; onNavigate: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-deep text-brand">
        <Icone aria-hidden="true" className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="font-semibold leading-5 text-ink">{titre}</p>
        <Link href={`/admin/router/${carte.routerId}`} onClick={onNavigate} className="text-[13px] leading-5 text-ink-soft underline underline-offset-2">
          {carte.routeur}
        </Link>
      </div>
    </div>
  );
}

const CADRE = "space-y-3 rounded-2xl border border-line bg-paper p-4";

function CarteAcces({ carte, onNavigate }: { carte: Acces; onNavigate: () => void }) {
  const acces = ACCES[carte.acces];
  const [vu, setVu] = useState<Revele | null>(null);
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function afficher() {
    setAttente(true);
    setErreur(null);
    const res = await revealRouterAccess(carte.routerId, carte.acces).catch(() => ({ error: "Connexion perdue. Réessayez." }));
    setAttente(false);
    if ("success" in res && res.success) setVu(res);
    else setErreur(res.error ?? "Accès illisible.");
  }

  return (
    <section aria-label={`${acces.label}, ${carte.routeur}`} className={CADRE}>
      <Entete icone={KeyRound} titre={`Accès ${acces.label}`} carte={carte} onNavigate={onNavigate} />
      {vu ? (
        <>
          <dl className="divide-y divide-line-soft border-y border-line-soft">
            {vu.adresse && <Valeur nom="Adresse" valeur={vu.adresse} />}
            <Valeur nom="Identifiant" valeur={vu.identifiant} />
            {vu.motDePasse && <Valeur nom="Mot de passe" valeur={vu.motDePasse} />}
          </dl>
          {!vu.motDePasse && <p className="text-sm leading-5 text-ink-soft">{acces.inconnu}</p>}
          {vu.usine && <p className="text-sm leading-5 text-ink-soft">C&apos;est le mot de passe de l&apos;étiquette ; il a pu être changé depuis.</p>}
          {!vu.adresse && (
            <p className="text-sm leading-5 text-ink">
              L&apos;accès à distance n&apos;est pas ouvert.{" "}
              <Link href={`/admin/remote-access/${carte.routerId}`} onClick={onNavigate} className="font-medium text-brand-deep underline underline-offset-2">
                L&apos;activer
              </Link>
            </p>
          )}
          {acces.local && <p className="text-sm leading-5 text-ink-soft">{acces.local}</p>}
          <div className="flex flex-wrap gap-2">
            {vu.lien?.startsWith("https://") && (
              <a href={vu.lien} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
                Ouvrir {acces.label}
                <ExternalLink aria-hidden="true" className="h-4 w-4" />
              </a>
            )}
            <button type="button" onClick={() => setVu(null)} className={buttonClass({ variant: "outline" })}>
              Masquer
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={afficher} disabled={attente} className={buttonClass({ block: true })}>
          {attente && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          Afficher l&apos;accès
        </button>
      )}
      {erreur && <p role="alert" className="text-sm leading-5 text-err">{erreur}</p>}
    </section>
  );
}

function Valeur({ nom, valeur }: { nom: string; valeur: string }) {
  const [copie, setCopie] = useState(false);
  return (
    <div className="flex items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <dt className="text-[13px] leading-5 text-ink-soft">{nom}</dt>
        <dd className="select-all break-all font-mono text-[15px] leading-6 text-ink">{valeur}</dd>
      </div>
      <button
        type="button"
        aria-label={copie ? `${nom} : copié` : `Copier : ${nom}`}
        onClick={async () => {
          // Refusé par le navigateur : la valeur reste sélectionnable d'un appui.
          if (await navigator.clipboard.writeText(valeur).then(() => false, () => true)) return;
          setCopie(true);
          setTimeout(() => setCopie(false), 2000);
        }}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-clay"
      >
        {copie ? <Check aria-hidden="true" className="h-5 w-5 text-ok" /> : <Copy aria-hidden="true" className="h-5 w-5" />}
      </button>
    </div>
  );
}

function CarteCorrectif({ carte, onNavigate, onAsk }: { carte: Correctif; onNavigate: () => void; onAsk: (question: string) => void }) {
  const { label, effet } = ROUTER_FIXES[carte.correctif];
  const [attente, setAttente] = useState(false);
  const [fait, setFait] = useState<RouterFixResult | null>(null);

  async function appliquer(admin?: { username: string; password: string }) {
    setAttente(true);
    const res = await applyRouterFix(carte.routerId, carte.correctif, admin).catch(() => ({
      error: "Réponse perdue : le correctif a pu passer. Demandez une vérification avant de recommencer.",
    }));
    setAttente(false);
    setFait(res ?? { summary: "Correctif appliqué." });
  }
  const reussi = fait && !fait.error;

  return (
    <section aria-label={`${label}, ${carte.routeur}`} className={CADRE}>
      <Entete icone={Wrench} titre={label} carte={carte} onNavigate={onNavigate} />
      {!reussi && <p className="text-sm leading-5 text-ink-soft">{effet}</p>}
      <div role="status" className="empty:hidden">
        {fait && (
          <p className={`rounded-xl px-3 py-2.5 text-sm leading-5 text-ink ${reussi ? "bg-ok-soft" : "bg-err-soft"}`}>
            {fait.error ?? fait.summary ?? "Correctif appliqué."}
          </p>
        )}
      </div>
      {fait?.needsAdmin ? (
        <RouterAdminForm busy={attente} submitLabel="Appliquer" onSubmit={appliquer} />
      ) : reussi ? (
        <div className="flex flex-wrap gap-2">
          {fait.needsReboot && (
            <Link href={`/admin/router/${carte.routerId}`} onClick={onNavigate} className={buttonClass()}>
              Redémarrer depuis la fiche
            </Link>
          )}
          <button
            type="button"
            onClick={() => onAsk(`Le correctif « ${label} » est appliqué sur ${carte.routeur}. Vérifie que c'est réparé.`)}
            className={buttonClass({ variant: "outline" })}
          >
            Vérifier que c&apos;est réparé
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => appliquer()} disabled={attente} className={buttonClass({ block: true })}>
          {attente && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {attente ? "Application en cours…" : fait ? "Réessayer" : "Appliquer"}
        </button>
      )}
    </section>
  );
}
