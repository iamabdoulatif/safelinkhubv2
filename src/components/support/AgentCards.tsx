"use client";

import { choisirReduite } from "./noura-ecran";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Coins, Copy, ExternalLink, Globe, KeyRound, ListChecks, Loader2, MousePointerClick, Wrench } from "lucide-react";
import { ExpiredTicketsList } from "@/app/admin/router/[id]/ExpiredTicketsDialog";
import RouterAdminForm from "@/app/admin/router/[id]/RouterAdminForm";
import { applyRouterFix, type RouterFixResult } from "@/components/mikrotik/apply-router-fix";
import { buttonClass } from "@/components/ui/Button";
import type { AgentCard, FormCard, RevenueCard, RouterCard, ShowCard, SourcesCard } from "@/lib/ai/agent-card";
import { ACCES } from "@/lib/mikrotik/router-access";
import { revealRouterAccess } from "@/lib/mikrotik/router-access-actions";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";

type Acces = Extract<RouterCard, { type: "acces" }>;
type Correctif = Extract<RouterCard, { type: "correctif" }>;
/**
 * Correctif encore à appliquer. Dit à la voix, un redémarrage part ; tout autre
 * correctif attend en plus « Confirmer » à l'écran (`null` rendu). `null` reçu :
 * plus rien à lancer.
 */
export type PretVoix = (carte: Correctif, appliquer: (() => Promise<RouterFixResult | null>) | null) => void;
type Revele = Extract<Awaited<ReturnType<typeof revealRouterAccess>>, { success: true }>;

export default function AgentCards({
  cartes,
  onAffiche,
  onNavigate,
  onAsk,
  onPret,
  onVerifier,
  onMontrer,
}: {
  cartes: AgentCard[];
  /** Ce fichier arrive après le texte : le fil se recale une fois la carte là. */
  onAffiche: () => void;
  onNavigate: () => void;
  /** Repose une question à l'agent, pour vérifier un correctif appliqué. */
  onAsk: (question: string) => void;
  onPret: PretVoix;
  /** Correctif passé : la conversation relit le routeur d'elle-même. */
  onVerifier: (carte: Correctif) => void;
  onMontrer: (carte: ShowCard) => void;
}) {
  useEffect(onAffiche, [onAffiche]);
  return cartes.map((c, i) =>
    c.type === "remplissage" ? (
      !!c.bilan?.length && <CarteRemplissage key={i} bilan={c.bilan} onNavigate={onNavigate} />
    ) : c.type === "montrer" ? (
      <CarteMontrer key={`${c.page}${c.bouton}`} carte={c} onMontrer={onMontrer} />
    ) : c.type === "sources" ? (
      <CarteSources key={c.sources[0]?.url} carte={c} />
    ) : c.type === "revenus" ? (
      <CarteRevenus key={`${c.du}${c.au}${c.zones.length}`} carte={c} />
    ) : c.type === "acces" ? (
      <CarteAcces key={`${c.routerId}${c.acces}`} carte={c} onNavigate={onNavigate} />
    ) : (
      <CarteCorrectif key={`${c.routerId}${c.correctif}`} carte={c} onNavigate={onNavigate} onAsk={onAsk} onPret={onPret} onVerifier={onVerifier} />
    ),
  );
}

function Entete({ icone: Icone, titre, children }: { icone: typeof KeyRound; titre: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-deep text-brand">
        <Icone aria-hidden="true" className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="font-semibold leading-5 text-ink">{titre}</p>
        {children}
      </div>
    </div>
  );
}

function LienRouteur({ carte, onNavigate }: { carte: RouterCard; onNavigate: () => void }) {
  return (
    <Link href={`/admin/router/${carte.routerId}`} onClick={onNavigate} className="text-[13px] leading-5 text-ink-soft underline underline-offset-2">
      {carte.routeur}
    </Link>
  );
}

const CADRE = "space-y-3 rounded-2xl border border-line bg-paper p-4";

function CarteRemplissage({ bilan, onNavigate }: { bilan: NonNullable<FormCard["bilan"]>; onNavigate: () => void }) {
  return (
    <section aria-label="Cases remplies" className={CADRE}>
      <Entete icone={ListChecks} titre={bilan.every((b) => b.erreur) ? "Case refusée" : "C'est écrit dans la page"}>
        <p className="text-[13px] leading-5 text-ink-soft">Relisez, corrigez si besoin, puis validez.</p>
      </Entete>
      <dl className="divide-y divide-line-soft border-y border-line-soft">
        {bilan.map((b) => (
          <div key={b.libelle} className="py-2.5">
            <dt className="text-[13px] leading-5 text-ink-soft">{b.libelle}</dt>
            <dd className={b.erreur ? "text-err" : "font-medium text-ink"}>{b.erreur ?? (b.valeur || "Vidée")}</dd>
          </div>
        ))}
      </dl>
      {/* Sur téléphone, la conversation couvre la page : ce bouton la referme. */}
      <button type="button" onClick={onNavigate} className={buttonClass({ variant: "outline", className: "w-full sm:hidden" })}>
        Voir les cases
      </button>
    </section>
  );
}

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
      <Entete icone={KeyRound} titre={`Accès ${acces.label}`}><LienRouteur carte={carte} onNavigate={onNavigate} /></Entete>
      {vu ? (
        <>
          <dl className="divide-y divide-line-soft border-y border-line-soft">
            {vu.adresse && <Valeur nom="Adresse" valeur={vu.adresse} />}
            <Valeur nom="Identifiant" valeur={vu.identifiant} />
            {vu.motDePasse && <Valeur nom="Mot de passe" valeur={vu.motDePasse} />}
          </dl>
          {!vu.motDePasse && <p className="text-sm text-ink-soft">{acces.inconnu}</p>}
          {vu.usine && <p className="text-sm text-ink-soft">C&apos;est le mot de passe de l&apos;étiquette ; il a pu être changé depuis.</p>}
          {!vu.adresse && (
            <p className="text-sm text-ink">
              L&apos;accès à distance n&apos;est pas ouvert.{" "}
              <Link href={`/admin/remote-access/${carte.routerId}`} onClick={onNavigate} className="font-medium text-brand-deep underline underline-offset-2">
                L&apos;activer
              </Link>
            </p>
          )}
          {acces.local && <p className="text-sm text-ink-soft">{acces.local}</p>}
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
      {erreur && <p role="alert" className="text-sm text-err">{erreur}</p>}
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

/** Après un redémarrage, le routeur ne répond pas avant plusieurs minutes : la vérification reste à demander. */
export const verifiable = (carte: Correctif, { needsReboot }: RouterFixResult) => !needsReboot && carte.correctif !== "redemarrage";

function CarteMontrer({ carte, onMontrer }: { carte: ShowCard; onMontrer: (carte: ShowCard) => void }) {
  const texte = carte.page ? "Ouvrir la page et me montrer" : "Me montrer de nouveau";
  return (
    <section aria-label={`Montrer « ${carte.bouton} »`} className={CADRE}>
      <Entete icone={MousePointerClick} titre={`« ${carte.bouton} »`}>
        <p className="text-[13px] leading-5 text-ink-soft">Je vous montre où il est. C&apos;est vous qui appuyez.</p>
      </Entete>
      {carte.page ? (
        <Link href={carte.page} onClick={() => onMontrer(carte)} className={buttonClass({ block: true })}>{texte}</Link>
      ) : (
        <button type="button" onClick={() => onMontrer(carte)} className={buttonClass({ variant: "outline", block: true })}>{texte}</button>
      )}
    </section>
  );
}

function CarteCorrectif({
  carte,
  onNavigate,
  onAsk,
  onPret,
  onVerifier,
}: {
  carte: Correctif;
  onNavigate: () => void;
  onAsk: (question: string) => void;
  onPret: PretVoix;
  onVerifier: (carte: Correctif) => void;
}) {
  const { label, effet } = ROUTER_FIXES[carte.correctif];
  const redemarrage = carte.correctif === "redemarrage";
  const [liste, setListe] = useState(false);
  const [attente, setAttente] = useState(false);
  const [fait, setFait] = useState<RouterFixResult | null>(null);
  /** L'accord est donné, il manque l'appui. */
  const [aConfirmer, setAConfirmer] = useState(false);

  async function appliquer(admin?: { username: string; password: string }) {
    setAttente(true);
    setAConfirmer(false);
    const res = await applyRouterFix(carte.routerId, carte.correctif, admin).catch(() => ({
      error: "Réponse perdue : le correctif a pu passer. Demandez une vérification avant de recommencer.",
    }));
    const bilan: RouterFixResult = res ?? { summary: "Correctif appliqué." };
    setAttente(false);
    setFait(bilan);
    if (!bilan.error && verifiable(carte, bilan)) onVerifier(carte);
    if (bilan.needsAdmin) choisirReduite(false); // réduite, elle cacherait le champ à remplir
    return bilan;
  }
  const reussi = fait && !fait.error;
  // Mot de passe demandé : il se tape, jamais à la voix.
  const pret = !attente && !reussi && !fait?.needsAdmin;
  useEffect(() => {
    onPret(carte, !pret ? null : redemarrage ? () => appliquer() : async () => {
      setAConfirmer(true);
      choisirReduite(false); // réduite, elle cacherait le bouton à toucher
      return null;
    });
    return () => onPret(carte, null);
  });

  return (
    <section aria-label={`${label}, ${carte.routeur}`} className={CADRE}>
      <Entete icone={Wrench} titre={label}><LienRouteur carte={carte} onNavigate={onNavigate} /></Entete>
      {!reussi && <p className="text-sm text-ink-soft">{effet}</p>}
      {!reussi && carte.correctif === "tickets-expires" && (
        <details className="rounded-xl border border-line" onToggle={(e) => setListe(e.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-ink">Voir les tickets concernés</summary>
          <div className="border-t border-line p-3">{liste && <ExpiredTicketsList routerId={carte.routerId} />}</div>
        </details>
      )}
      <div role="status" className="empty:hidden">
        {fait && (
          <p className={`rounded-xl px-3 py-2.5 text-sm text-ink ${reussi ? "bg-ok-soft" : "bg-err-soft"}`}>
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
            onClick={() => onAsk(redemarrage ? `${carte.routeur} vient de redémarrer. Vérifie qu'il est bien revenu en ligne.` : `Le correctif « ${label} » est appliqué sur ${carte.routeur}. Vérifie que c'est réparé.`)}
            className={buttonClass({ variant: "outline" })}
          >
            {redemarrage ? "Vérifier qu'il est revenu" : "Vérifier que c'est réparé"}
          </button>
        </div>
      ) : aConfirmer ? (
        <div className="space-y-3 rounded-xl bg-clay p-3">
          <p role="status" className="text-sm font-medium text-ink">Accord reçu. Touchez « Confirmer » pour l&apos;appliquer sur {carte.routeur}.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => appliquer()} className={buttonClass({ className: "flex-1" })}>Confirmer</button>
            <button type="button" onClick={() => setAConfirmer(false)} className={buttonClass({ variant: "outline" })}>Annuler</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => appliquer()} disabled={attente} className={buttonClass({ block: true })}>
          {attente && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {attente ? (redemarrage ? "Envoi du redémarrage…" : "Application en cours…") : fait ? "Réessayer" : redemarrage ? "Redémarrer" : "Appliquer"}
        </button>
      )}
    </section>
  );
}

const francs = (n: number) => `${n.toLocaleString("fr-FR")} F`;
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const heure = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** Zones visibles d'emblée ; les autres se déplient. */
const ZONES_VISIBLES = 5;

function CarteSources({ carte }: { carte: SourcesCard }) {
  return (
    <section aria-label="Sources" className={CADRE}>
      <Entete icone={Globe} titre="Sources" />
      <ul className="divide-y divide-line-soft">
        {carte.sources.map(({ titre, url }) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-11 items-center justify-between gap-3 py-2 text-ink">
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-5 underline underline-offset-2 [overflow-wrap:anywhere]">{titre}</span>
                <span className="block text-[13px] leading-5 text-ink-soft">{new URL(url).hostname}</span>
              </span>
              <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CarteRevenus({ carte }: { carte: RevenueCard }) {
  const somme = (cle: "online" | "mikhmon") => carte.zones.reduce((t, z) => t + z[cle], 0);
  const enLigne = somme("online");
  const mikhmon = somme("mikhmon");
  const actives = carte.zones.filter((z) => z.online + z.mikhmon > 0);
  const releves = carte.zones.flatMap((z) => (z.readAt ? [z.readAt] : [])).sort().map(heure);
  const [premier, dernier] = [releves[0], releves.at(-1)];
  const reste = carte.incompletes.length - ZONES_VISIBLES;

  return (
    <section aria-label="Revenus par zone" className={CADRE}>
      <Entete icone={Coins} titre={carte.zones.length === 1 ? `Revenus de ${carte.zones[0].zone}` : "Revenus par zone"}>
        <p className="text-[13px] leading-5 text-ink-soft">{carte.du === carte.au ? jour(carte.du) : `Du ${jour(carte.du)} au ${jour(carte.au)}`}</p>
      </Entete>
      <p className="font-semibold tabular-nums text-ink">
        <span className="text-2xl leading-8">{francs(enLigne + mikhmon)}</span>
      </p>
      <dl className="divide-y divide-line-soft border-y border-line-soft tabular-nums">
        {([["Tickets MikHmon", mikhmon], ["Payés en ligne (SafeLinkHub)", enLigne]] as const).map(([nom, montant]) => (
          <div key={nom} className="flex items-baseline justify-between gap-3 py-2 text-sm leading-5">
            <dt className="text-ink-soft">{nom}</dt>
            <dd className="whitespace-nowrap font-medium text-ink">{francs(montant)}</dd>
          </div>
        ))}
      </dl>
      {carte.zones.length > 1 && actives.length > 0 && (
        <>
          <ListeZones zones={actives.slice(0, ZONES_VISIBLES)} />
          {actives.length > ZONES_VISIBLES && (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink underline underline-offset-2">
                Voir les {actives.length - ZONES_VISIBLES} autres zones
              </summary>
              <ListeZones zones={actives.slice(ZONES_VISIBLES)} />
            </details>
          )}
        </>
      )}
      <p className="text-[13px] leading-5 text-ink-soft">
        {premier && (premier === dernier ? `MikHmon relevé le ${premier}. ` : `MikHmon relevé entre le ${premier} et le ${dernier}. `)}
        {carte.incompletes.length > 0 && `Pas à jour (hors ligne ou jamais lu) : ${carte.incompletes.slice(0, ZONES_VISIBLES).join(", ")}${reste > 0 ? ` et ${reste} autre${reste > 1 ? "s" : ""}` : ""}. `}
        {actives.length < carte.zones.length && `${carte.zones.length - actives.length} zone${carte.zones.length - actives.length > 1 ? "s" : ""} sans vente. `}
        Un ticket payé en ligne n&apos;est compté qu&apos;une fois.
      </p>
    </section>
  );
}

function ListeZones({ zones }: { zones: RevenueCard["zones"] }) {
  return (
    <ul className="divide-y divide-line-soft">
      {zones.map((z, i) => (
        <li key={i} className="flex items-baseline justify-between gap-3 py-2 tabular-nums">
          <span className="min-w-0">
            <span className="block text-sm font-medium leading-5 text-ink [overflow-wrap:anywhere]">{z.zone}</span>
            <span className="block text-[13px] leading-5 text-ink-soft">
              MikHmon {francs(z.mikhmon)} · en ligne {francs(z.online)}
            </span>
          </span>
          <span className="whitespace-nowrap text-sm font-semibold text-ink">{francs(z.online + z.mikhmon)}</span>
        </li>
      ))}
    </ul>
  );
}
