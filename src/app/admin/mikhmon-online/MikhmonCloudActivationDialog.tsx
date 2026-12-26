"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Cloud, Loader2, Router as RouterIcon, ShieldCheck, X } from "lucide-react";
import Logo from "@/components/landing/Logo";
import { enablePortForward } from "@/lib/mikrotik/port-forward";
import { resolveMikhmonCloudTunnel } from "@/lib/mikrotik/mikhmon-cloud-activation";
import { editionForRouter, MIKHMON_EDITIONS, type MikhmonEditionId } from "@/lib/mikrotik/mikhmon-editions";
import type { BillingPeriod } from "@/lib/mikrotik/billing-plans";
import { BILLING_PERIODS, remoteAccessPriceFcfa } from "@/lib/billing/remote-access-gate-config";
import { normalizeCustomSlug, routerCloudSlug } from "@/lib/mikrotik/mikhmon-cloud-domain";
import RemoteAccessPaywallModal from "../remote-access/RemoteAccessPaywallModal";

type CloudRouter = {
  id: string;
  name: string;
  model: string | null;
  supportsContainers?: boolean | null;
  connectionMethod?: string;
  tunnelIp?: string | null;
};

const titleStyle = { fontFamily: '"Arial Black", Arial, sans-serif' };

export default function MikhmonCloudActivationDialog({
  open,
  onClose,
  router,
  superadmin,
  baseDomain = "mikhmon.safelinkhub.io",
}: {
  open: boolean;
  onClose: () => void;
  router: CloudRouter;
  superadmin: boolean;
  /** Base des sous-domaines, lue côté serveur (variable d'environnement). */
  baseDomain?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [paywall, setPaywall] = useState(false);
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [activated, setActivated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* L’édition suit la capacité détectée, tout en laissant le choix à
     l’opérateur pour les routeurs rétrogradés ou les migrations. */
  const [edition, setEdition] = useState<MikhmonEditionId>(() => editionForRouter(router.supportsContainers)?.id ?? "v6");
  const [period, setPeriod] = useState<BillingPeriod>("monthly");
  const closeRef = useRef<HTMLButtonElement>(null);
  /* Pré-rempli avec le nom dérivé — celui qui serait attribué sans rien faire.
     L'exploitant part donc d'une adresse valide et la raccourcit, au lieu de
     découvrir un identifiant illisible APRÈS l'activation. */
  const [slug, setSlug] = useState(() => routerCloudSlug(router.name, router.id));
  const verdictSlug = normalizeCustomSlug(slug);
  const tunnel = resolveMikhmonCloudTunnel(router.connectionMethod, router.tunnelIp);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, pending]);

  if (!open) return null;

  function startActivation() {
    if (!tunnel.ready) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await enablePortForward(router.id, "mikhmon", period, edition, slug);
        if ("needsAuthorization" in result && result.needsAuthorization) {
          setPaywall(true);
          return;
        }
        if ("error" in result && result.error) {
          setError(result.error);
          return;
        }
        setActivated(true);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "L’activation n’a pas pu être terminée.");
      }
    });
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-slate-deep/55 p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`mikhmon-cloud-title-${router.id}`}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !pending) onClose();
        }}
      >
        <div className="mx-auto my-3 w-full max-w-6xl overflow-hidden rounded-xl border border-line bg-paper shadow-modal sm:my-8">
          <header className="flex items-center justify-between border-b border-line-soft bg-white px-5 py-4 sm:px-7">
            <Logo />
            <button
              type="button"
              onClick={() => {
                if (activated && typeof window !== "undefined") {
                  window.location.reload();
                  return;
                }
                onClose();
              }}
              disabled={pending}
              aria-label="Fermer"
              ref={closeRef}
              className="rounded-full border border-line-soft p-2 text-ink-soft transition hover:border-line hover:bg-clay disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className={`grid lg:grid-cols-[220px_minmax(0,1fr)] ${activated ? "" : "xl:grid-cols-[220px_minmax(0,1fr)_258px]"}`}>
            <aside className="bg-slate-deep px-5 py-6 text-paper sm:px-6 lg:min-h-[580px]">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                Nouvelle liaison
              </p>
              <h2 className="mt-2 text-lg leading-tight text-white" style={titleStyle}>
                Création d’un accès
              </h2>

              <ol className="mt-8 space-y-5">
                {[
                  ["1", "Choisir le routeur", "Sélectionné"],
                  ["2", "Vérifier le tunnel", tunnel.ready ? "Disponible" : "À configurer"],
                  ["3", "Activer le service", superadmin ? "Accès superadmin" : "Facturation manuelle"],
                  ["4", "Recevoir le domaine", "Mise en ligne"],
                ].map(([number, label, note], index) => {
                  const active = index === 0 || (index === 1 && tunnel.ready);
                  return (
                    <li key={number} className="relative grid grid-cols-[25px_1fr] gap-2.5">
                      {index < 3 && <i className="absolute left-[11px] top-6 h-8 w-px bg-white/25" />}
                      <span
                        className={`relative z-10 grid h-[23px] w-[23px] place-items-center rounded-full border text-xs font-bold ${
                          active
                            ? "border-brand bg-brand text-slate-deep"
                            : "border-white/40 text-white/70"
                        }`}
                      >
                        {number}
                      </span>
                      <span>
                        <strong className="block pt-0.5 text-xs text-white">{label}</strong>
                        <small className="mt-1 block text-xs text-white/65">{note}</small>
                      </span>
                    </li>
                  );
                })}
              </ol>

              <p className="mt-9 border-t border-white/25 pt-4 text-xs leading-5 text-white/75">
                La configuration de ce routeur reste inchangée : aucun Container, VETH ou NAT MikHmon ne sera ajouté.
              </p>
            </aside>

            <section className="p-5 sm:p-8">
              {activated ? (
                <div className="mx-auto flex max-w-lg flex-col items-start py-10">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-brand text-ink">
                    <Check className="h-6 w-6" />
                  </span>
                  <p className="mt-6 text-xs font-bold uppercase tracking-[0.14em] text-brand-deep">Activation lancée</p>
                  <h1 id={`mikhmon-cloud-title-${router.id}`} className="mt-2 text-2xl leading-tight text-slate-deep" style={titleStyle}>
                    Votre domaine MikHmon est en préparation.
                  </h1>
                  <p className="mt-3 text-sm leading-6 text-ink-soft">
                    SafeLinkHub vient de créer l’instance cloud reliée à {router.name}. La carte MikHmon Online affichera son domaine HTTPS dès le rafraîchissement.
                  </p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="mt-7 rounded-full border border-slate-deep bg-brand px-5 py-2.5 text-sm font-semibold text-slate-deep transition hover:brightness-95"
                  >
                    Voir MikHmon Online
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-deep">MikHmon Online</p>
                  <h1 id={`mikhmon-cloud-title-${router.id}`} className="mt-2 text-2xl leading-tight text-slate-deep sm:text-3xl" style={titleStyle}>
                    Raccordez ce routeur à MikHmon.
                  </h1>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-soft">
                    L’application crée un domaine dédié sur l’infrastructure SafeLinkHub et le relie au tunnel déjà configuré sur le routeur.
                  </p>

                  <div className="mt-7 border-y border-line py-4">
                    <div className="grid grid-cols-[42px_1fr] items-center gap-3 sm:grid-cols-[42px_1fr_auto]">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-slate-deep">
                        <RouterIcon className="h-5 w-5" />
                      </span>
                      <span>
                        <strong className="block text-sm text-ink">{router.name}</strong>
                        <small className="mt-1 block font-mono text-xs text-ink-soft">{router.model ?? "Modèle à confirmer"}</small>
                      </span>
                      <span className="col-start-2 mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-ok sm:col-start-auto sm:mt-0">
                        <i className="h-2 w-2 rounded-full bg-brand ring-1 ring-ink" /> Tunnel {tunnel.ready ? "disponible" : "à configurer"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-7">
                    <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.13em] text-ink-soft">
                      Liaison détectée <i className="h-px flex-1 bg-line-soft" />
                    </div>
                    <div className="mt-3 divide-y divide-line-soft border-y border-line-soft">
                      <ProtocolRow
                        title="WireGuard"
                        detail="RouterOS 7.0 à 7.24.1 — le tunnel WireGuard existant est utilisé."
                        selected={tunnel.id === "wireguard"}
                      />
                      <ProtocolRow
                        title="OpenVPN"
                        detail="RouterOS 6.x — le tunnel OpenVPN existant est utilisé."
                        selected={tunnel.id === "openvpn"}
                      />
                      <ProtocolRow
                        title="L2TP"
                        detail="RouterOS 6.x ou 7.x — le tunnel L2TP existant est utilisé."
                        selected={tunnel.id === "l2tp"}
                      />
                    </div>
                  </div>

                  <div className="mt-7">
                    <label
                      htmlFor={`slug-${router.id}`}
                      className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.13em] text-ink-soft"
                    >
                      Adresse du tableau <i className="h-px flex-1 bg-line-soft" />
                    </label>
                    <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-2 font-mono text-sm">
                      <span className="text-ink-soft">https://</span>
                      <input
                        id={`slug-${router.id}`}
                        value={slug}
                        onChange={(e) => setSlug(e.target.value)}
                        spellCheck={false}
                        autoCapitalize="none"
                        autoComplete="off"
                        name="mikhmon-domain"
                        aria-invalid={!verdictSlug.ok}
                        className={`min-w-[10rem] flex-1 border-b-2 bg-transparent px-1 py-1 font-mono text-ink outline-none ${
                          verdictSlug.ok ? "border-brand" : "border-err"
                        }`}
                      />
                      <span className="text-ink-soft">.{baseDomain}</span>
                    </div>
                    <p className={`mt-2 text-xs leading-5 ${verdictSlug.ok ? "text-ink-soft" : "text-err"}`}>
                      {verdictSlug.ok
                        ? "Modifiable seulement maintenant : l’adresse est figée dès l’activation."
                        : verdictSlug.erreur}
                    </p>
                  </div>

                  <div className="mt-7">
                    <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.13em] text-ink-soft">
                      Durée de l’accès <i className="h-px flex-1 bg-line-soft" />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {BILLING_PERIODS.map((option) => {
                        const selected = period === option.id;
                        const price = remoteAccessPriceFcfa("mikhmon", option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setPeriod(option.id)}
                            className={`min-h-16 rounded-xl border px-3 py-2 text-left transition ${
                              selected ? "border-slate-deep bg-slate-deep text-white" : "border-line bg-paper text-ink hover:border-brand-deep"
                            }`}
                          >
                            <span className="block text-xs font-semibold">{option.label}</span>
                            <span className={`mt-1 block text-sm font-bold ${selected ? "text-brand" : "text-brand-deep"}`}>
                              {price.toLocaleString("fr-FR")} XOF
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-ink-soft">Le tarif est appliqué au moment du paiement et conservé pour toute la durée choisie.</p>
                  </div>

                  <div className="mt-7">
                    <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.13em] text-ink-soft">
                      Édition de MikHmon <i className="h-px flex-1 bg-line-soft" />
                    </div>
                    <div className="mt-3 divide-y divide-line-soft border-y border-line-soft">
                      {(["v6", "v7"] as const).map((id) => {
                        const e = MIKHMON_EDITIONS[id];
                        const choisi = edition === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setEdition(id)}
                            aria-pressed={choisi}
                            className="grid w-full grid-cols-[20px_1fr] items-start gap-3 py-3 text-left"
                          >
                            <span
                              className={`mt-0.5 h-[18px] w-[18px] rounded-full ${
                                choisi ? "border-[5px] border-slate-deep bg-brand" : "border border-line bg-white"
                              }`}
                            />
                            <span>
                              <strong className="block text-sm text-ink">
                                {e.label}{" "}
                                <span className="font-mono text-xs font-normal text-brand-deep">
                                  {e.routerOs}
                                </span>
                              </strong>
                              <small className="mt-1 block text-xs leading-5 text-ink-soft">
                                {e.audience} {e.origine}
                              </small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {tunnel.ready ? (
                    <div className="mt-5 grid grid-cols-[22px_1fr] gap-3 border-l-4 border-brand bg-clay px-4 py-3 text-sm leading-6 text-ink-soft">
                      <Cloud className="mt-0.5 h-5 w-5 text-brand-deep" />
                      <p>
                        MikHmon est déployé dans le cloud SafeLinkHub. Votre routeur reste inchangé : aucune couche Container n’est écrite sur son stockage.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-5 grid grid-cols-[22px_1fr] gap-3 border-l-4 border-warn bg-clay px-4 py-3 text-sm leading-6 text-ink-soft">
                      <ShieldCheck className="mt-0.5 h-5 w-5 text-warn" />
                      <p>Configurez d’abord le tunnel SafeLinkHub de ce routeur. L’instance cloud ne peut pas joindre une connexion directe ou sans adresse de tunnel.</p>
                    </div>
                  )}

                  {requestSubmitted && (
                    <p className="mt-4 border border-ok/30 bg-ok/10 px-4 py-3 text-sm leading-6 text-ok">
                      C’est enregistré. L’accès s’ouvre automatiquement dès que le paiement est validé.
                    </p>
                  )}
                  {error && <p className="mt-4 border border-err/30 bg-err/10 px-4 py-3 text-sm leading-6 text-err">{error}</p>}

                  <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
                    <button type="button" onClick={onClose} className="text-sm font-semibold text-ink-soft hover:text-ink">
                      ← Retour à MikHmon Online
                    </button>
                    <button
                      type="button"
                      onClick={startActivation}
                      disabled={!tunnel.ready || pending || !verdictSlug.ok}
                      className="btn btn-md btn-primary inline-flex items-center gap-2"
                    >
                      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                      {superadmin ? "Activer le domaine" : "Continuer vers la facturation"}
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* « Ce qui sera créé » — la colonne que la maquette pose à droite.
                Masquée une fois l'activation lancée : à ce moment-là elle
                annoncerait au futur ce que l'écran de succès dit au passé. */}
            {!activated && (
              <aside className="border-t border-line bg-clay px-5 py-6 xl:border-l xl:border-t-0">
                <i className="block h-1 w-7 bg-brand" />
                <p className="mt-4 text-xs font-bold uppercase tracking-[0.16em] text-ink-soft">
                  Ce qui sera créé
                </p>
                <h2 className="mt-2 text-base leading-tight text-slate-deep" style={titleStyle}>
                  Un accès distinct pour ce routeur.
                </h2>

                <dl className="mt-4">
                  <Fait titre="Un domaine dédié">
                    Une adresse MikHmon propre à {router.name}, disponible après l’activation.
                  </Fait>
                  <Fait titre="Aucun service à héberger">
                    Le tableau MikHmon tourne dans l’infrastructure SafeLinkHub, pas sur le routeur.
                  </Fait>
                  <Fait titre="Activation maîtrisée">
                    {superadmin
                      ? "Votre compte active le domaine immédiatement, sans passer par le paiement."
                      : "La facturation est validée depuis MikHmon Online avant la mise en ligne."}
                  </Fait>
                </dl>

                {superadmin && (
                  <div className="mt-5 border border-slate-deep bg-white p-3">
                    <strong className="block text-xs text-ink">Vous êtes superadmin</strong>
                    <p className="mt-1 text-xs leading-5 text-ink-soft">
                      L’accès reste activable sans paiement ; la confirmation sert simplement à
                      tracer le déploiement.
                    </p>
                  </div>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>

      {paywall && (
        <RemoteAccessPaywallModal
          open
          onClose={() => setPaywall(false)}
          routerId={router.id}
          service="mikhmon"
          latestStatus={null}
          initialPeriod={period}
          activation={{ mode: "cloud", edition, slug }}
          onSubmitted={(selectedPeriod) => {
            if (selectedPeriod) setPeriod(selectedPeriod);
            setPaywall(false);
            setRequestSubmitted(true);
          }}
        />
      )}
    </>
  );
}

function ProtocolRow({ title, detail, selected }: { title: string; detail: string; selected: boolean }) {
  return (
    <div className="grid grid-cols-[18px_1fr_auto] gap-3 py-3.5">
      <span
        className={`mt-0.5 h-[18px] w-[18px] rounded-full border ${
          selected ? "border-[5px] border-slate-deep bg-brand" : "border-line-soft bg-paper"
        }`}
        aria-hidden="true"
      />
      <span>
        <strong className="block text-sm text-ink">{title}</strong>
        <small className="mt-1 block text-xs leading-5 text-ink-soft">{detail}</small>
      </span>
      {selected && <span className="mt-0.5 bg-brand px-2 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-slate-deep">Détecté</span>}
    </div>
  );
}

/** Une ligne de la colonne « ce qui sera créé » : intitulé, puis conséquence. */
function Fait({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line-soft py-4 first:border-t-slate-deep">
      <dt className="text-xs font-bold text-ink">{titre}</dt>
      <dd className="mt-1 text-xs leading-5 text-ink-soft">{children}</dd>
    </div>
  );
}
