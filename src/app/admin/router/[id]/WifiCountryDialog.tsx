"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Globe, Loader2, X } from "lucide-react";
import { ROUTEROS_WIFI_COUNTRY, routerOsWifiCountry, WIFI_COUNTRY_FALLBACK } from "@/lib/intl/router-regions";
import { setRouterWifiCountry } from "@/lib/mikrotik/router-settings-actions";
import Button from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { useTr } from "@/lib/i18n/phrases/client";

/** Le pays Wi-Fi du routeur, présélectionné sur le pays de résidence du propriétaire. */
export default function WifiCountryDialog({ routerId, routerName, pays, onClose, onDone }: { routerId: string; routerName: string; pays: string; onClose: () => void; onDone: (text: string) => void }) {
  const tr = useTr();
  const connu = Boolean(routerOsWifiCountry(pays));
  const [choix, setChoix] = useState(connu ? pays : WIFI_COUNTRY_FALLBACK);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fenetre = useRef<HTMLDialogElement>(null);
  useEffect(() => fenetre.current?.showModal(), []);

  const noms = new Intl.DisplayNames(tr.locale, { type: "region" });
  const liste = Object.keys(ROUTEROS_WIFI_COUNTRY)
    .map((iso2) => ({ iso2, nom: noms.of(iso2) ?? iso2 }))
    .sort((a, b) => a.nom.localeCompare(b.nom, tr.locale));

  function appliquer() {
    setError(null);
    start(async () => {
      const res: { error?: string; summary?: string } = await setRouterWifiCountry(routerId, choix).catch(() => ({
        error: "Réponse perdue. Regardez l'état du routeur avant de recommencer.",
      }));
      if (res.error) return setError(res.error);
      onDone(res.summary ?? "");
    });
  }

  return (
    <dialog
      ref={fenetre}
      aria-labelledby="pays-titre"
      onCancel={(e) => pending && e.preventDefault()}
      onClose={onClose}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-xl border border-line bg-paper p-0 text-ink shadow-modal backdrop:bg-slate-deep/55"
    >
      <header className="flex items-start gap-3 border-b border-line-soft px-5 py-4 sm:px-6">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-deep">
          <Globe aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="pays-titre" className="text-base font-bold leading-snug">{tr("Pays du Wi-Fi")}</h2>
          <p className="mt-1 text-sm text-ink-soft">{tr("Routeur : ")}{routerName}</p>
        </div>
        <button type="button" onClick={() => fenetre.current?.close()} disabled={pending} aria-label={tr("Fermer")} className="grid h-11 w-11 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink disabled:opacity-50">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <Field
          id="pays-wifi"
          label={tr("Pays")}
          hint={
            connu
              ? tr("Pays de résidence du propriétaire : {0}.", [noms.of(pays) ?? pays])
              : pays
                ? tr("MikroTik ne propose pas ce pays : {0}. Le réglage d'installation (États-Unis) est choisi à la place.", [noms.of(pays) ?? pays])
                : tr("Le profil du propriétaire n'indique pas de pays. Choisissez celui où se trouve le routeur.")
          }
        >
          <Select value={choix} onChange={(e) => setChoix(e.target.value)} disabled={pending}>
            {liste.map((p) => <option key={p.iso2} value={p.iso2}>{p.nom}</option>)}
            <option value={WIFI_COUNTRY_FALLBACK}>{tr("États-Unis (réglage d'installation)")}</option>
          </Select>
        </Field>
        <p className="text-[13px] leading-5 text-ink-soft">{tr("Le Wi-Fi se coupe jusqu'à une minute. S'il n'émet plus ensuite, l'ancien réglage revient tout seul.")}</p>
        {error && <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm">{tr(error)}</p>}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft bg-clay/50 px-5 py-3 sm:px-6">
        <Button variant="outline" onClick={() => fenetre.current?.close()} disabled={pending}>{tr("Fermer")}</Button>
        <Button onClick={appliquer} disabled={pending} aria-busy={pending}>
          {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {pending ? tr("Réglage en cours…") : tr("Régler le pays")}
        </Button>
      </footer>
    </dialog>
  );
}
