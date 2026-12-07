"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { OPEN_EVENT, saveConsent, useConsent } from "./consent";

/* Pas de bandeau sur le portail captif (mini-navigateur des clients Wi-Fi,
   paiement en cours) ni sur les aperçus : aucun traceur n'y est chargé sans
   accord, il n'y a donc rien à demander. */
const HIDDEN = [/^\/portal(\/|$)/, /^\/api\//];

const CATEGORIES = [
  { key: "analytics", label: "Mesure d'audience", hint: "Google Analytics et Google Tag Manager : pages vues, provenance des visites." },
  { key: "marketing", label: "Publicité et réseaux sociaux", hint: "Pixels Meta et TikTok, annonces Google AdSense du blog." },
] as const;

export default function CookieConsent() {
  const pathname = usePathname() ?? "/";
  const consent = useConsent();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [choice, setChoice] = useState({ analytics: false, marketing: false });

  useEffect(() => {
    const show = () => {
      setChoice({ analytics: consent?.analytics ?? false, marketing: consent?.marketing ?? false });
      setCustom(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [consent]);

  const firstVisit = consent === null && !HIDDEN.some((r) => r.test(pathname));
  if (!open && !firstVisit) return null;

  const decide = (c: { analytics: boolean; marketing: boolean }) => {
    saveConsent(c);
    setOpen(false);
    setCustom(false);
  };
  const none = { analytics: false, marketing: false };
  const all = { analytics: true, marketing: true };

  return (
    <div className="theme-slate fixed inset-0 z-[100] flex items-end justify-center p-3 sm:items-center sm:p-6" style={{ background: "rgba(16,22,15,.45)" }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cookie-title"
        className="relative w-full max-w-xl rounded-2xl border border-line bg-paper p-6 text-ink shadow-2xl sm:p-8"
      >
        <button
          type="button"
          onClick={() => decide(consent ?? none)}
          aria-label="Fermer (refuse les cookies non nécessaires)"
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
        <h2 id="cookie-title" className="pr-10 font-display text-2xl font-bold tracking-tight">
          Cookies &amp; confidentialité
        </h2>
        <p className="mt-3 text-[15px] leading-7 text-ink">
          Nous utilisons des cookies pour faire fonctionner le service, mesurer notre audience et, si vous l&apos;acceptez,
          personnaliser la publicité. Vous choisissez ceux que vous acceptez, et pouvez changer d&apos;avis à tout moment.
        </p>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <a href="/legal/cookies" className="underline underline-offset-2">Politique cookies</a>
          <a href="/legal/privacy" className="underline underline-offset-2">Politique de confidentialité</a>
        </p>

        {custom ? (
          <fieldset className="mt-5 space-y-3">
            <legend className="sr-only">Catégories de cookies</legend>
            <label className="flex items-start gap-3 rounded-xl border border-line bg-clay px-4 py-3">
              <input type="checkbox" checked disabled className="mt-1 h-5 w-5" />
              <span>
                <span className="block font-semibold">Nécessaires — toujours actifs</span>
                <span className="block text-xs text-ink-soft">Connexion, sécurité, langue et mémorisation de ce choix.</span>
              </span>
            </label>
            {CATEGORIES.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-4 py-3 hover:bg-clay">
                <input
                  type="checkbox"
                  checked={choice[c.key]}
                  onChange={(e) => setChoice({ ...choice, [c.key]: e.target.checked })}
                  className="mt-1 h-5 w-5"
                />
                <span>
                  <span className="block font-semibold">{c.label}</span>
                  <span className="block text-xs text-ink-soft">{c.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button type="button" onClick={() => decide(all)} className="slate-btn slate-btn-dark min-h-12 px-4 text-base">
            Tout accepter
          </button>
          <button type="button" onClick={() => decide(none)} className="slate-btn slate-btn-ghost min-h-12 border-ink px-4 text-base">
            Tout refuser
          </button>
          {custom ? (
            <button type="button" onClick={() => decide(choice)} className="slate-btn slate-btn-ghost min-h-12 border-ink px-4 text-base">
              Enregistrer
            </button>
          ) : (
            <button type="button" onClick={() => setCustom(true)} className="slate-btn slate-btn-ghost min-h-12 border-ink px-4 text-base">
              Personnaliser
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
