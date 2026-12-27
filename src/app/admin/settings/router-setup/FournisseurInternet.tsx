"use client";

import { Cable, Mic, Router, SatelliteDish, Signal, type LucideIcon } from "lucide-react";
import ChoiceCards from "@/components/ui/ChoiceCards";
import { NOURA } from "@/components/support/support-chat-ui";
import { ouvrirNoura, useNouraPresente } from "@/components/support/noura-ecran";
import { INTERNET_PROVIDERS, internetProvider, type InternetProvider, type InternetProviderId } from "@/lib/mikrotik/internet-providers";
import { useTr } from "@/lib/i18n/phrases/client";

const GENRE: Record<InternetProvider["kind"], { icon: LucideIcon; label: string }> = {
  fibre: { icon: Cable, label: "Fibre optique" },
  satellite: { icon: SatelliteDish, label: "Satellite" },
  autre: { icon: Signal, label: "4G, radio ou autre opérateur" },
};

/** Noura demande le fournisseur, on le choisit en cartes, et le lien se trace jusqu'au MikroTik. */
export default function FournisseurInternet({
  value,
  onChange,
  routerName,
}: {
  value: InternetProviderId | null;
  onChange: (id: InternetProviderId) => void;
  routerName: string;
}) {
  const tr = useTr();
  const noura = useNouraPresente();
  const choisi = internetProvider(value);
  const Icone = choisi ? GENRE[choisi.kind].icon : Signal;
  const phrase = !choisi
    ? tr("Quel abonnement est branché sur ce routeur ? Touchez sa carte.")
    : choisi.kind === "fibre"
      ? tr("Reliez le boîtier {0} au port internet du MikroTik avec un câble réseau.", [choisi.name])
      : choisi.kind === "satellite"
        ? tr("Reliez l'équipement {0} au port internet du MikroTik avec un câble réseau.", [choisi.name])
        : tr("Reliez votre modem ou votre antenne au port internet du MikroTik avec un câble réseau.");

  return (
    <>
      <div className="rounded-xl bg-slate-deep p-4 text-white sm:p-5">
        <div className="flex items-center gap-3">
          {noura && (
            // eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille
            <img src={NOURA} alt="Noura" width={44} height={44} className="h-11 w-11 shrink-0 rounded-full" />
          )}
          <p role="status" className="min-w-0 flex-1 text-sm">{phrase}</p>
          {noura && (
            <button
              type="button"
              onClick={ouvrirNoura}
              aria-label={tr("Répondre à Noura à voix haute")}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-slate-deep hover:bg-white focus-visible:outline-white"
            >
              <Mic aria-hidden="true" className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* `key` : le trait se retrace à chaque nouveau choix. */}
        <div key={value ?? "aucun"} aria-hidden="true" className="mt-4 flex items-start border-t border-slate-deep-line pt-4">
          <Bout icon={Icone} nom={choisi ? tr(choisi.name) : tr("À choisir")} allume={Boolean(choisi)} />
          <svg viewBox="0 0 200 48" preserveAspectRatio="none" className={`h-12 min-w-0 flex-1 ${choisi ? "lien-trace text-brand" : "text-slate-deep-soft"}`}>
            <path
              d={choisi?.kind === "satellite" ? "M4 24 Q100 -16 196 24" : "M4 24 H196"}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={choisi && choisi.kind !== "satellite" ? undefined : "2 8"}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <Bout icon={Router} nom={routerName} allume={Boolean(choisi)} arrivee />
        </div>
      </div>

      <ChoiceCards
        name="fournisseur"
        aria-label={tr("Fournisseur internet")}
        className="grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] [&>*:last-child]:col-span-full"
        value={value}
        onChange={onChange}
        options={INTERNET_PROVIDERS.map((p) => ({
          value: p.id,
          icon: GENRE[p.kind].icon,
          title: tr(p.name),
          text: tr(GENRE[p.kind].label),
        }))}
      />
    </>
  );
}

function Bout({ icon: Icon, nom, allume, arrivee = false }: { icon: LucideIcon; nom: string; allume: boolean; arrivee?: boolean }) {
  return (
    <span className="flex w-24 shrink-0 flex-col items-center gap-2 text-center sm:w-32">
      <span className="relative grid h-12 w-12 place-items-center rounded-xl border border-slate-deep-soft text-slate-deep-soft">
        <Icon className="h-6 w-6" />
        {allume && (
          <span className={`absolute -inset-px grid place-items-center rounded-xl bg-brand text-slate-deep ${arrivee ? "lien-arrivee" : ""}`}>
            <Icon className="h-6 w-6" />
          </span>
        )}
      </span>
      <span className="w-full break-words text-xs font-medium">{nom}</span>
    </span>
  );
}
