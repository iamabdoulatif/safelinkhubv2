"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { OPEN_EVENT, saveConsent, useConsent } from "./consent";

/* Pas de bandeau sur le portail captif (mini-navigateur des clients Wi-Fi,
   paiement en cours) ni sur les aperçus : aucun traceur n'y est chargé sans
   accord, il n'y a donc rien à demander. */
const HIDDEN = [/^\/portal(\/|$)/, /^\/api\//];

const TEXTS = {
  fr: {
    title: "Cookies et confidentialité",
    text: "Ils mesurent l'audience et, avec votre accord, personnalisent la publicité. Vous changez d'avis quand vous voulez.",
    cookies: "Politique cookies",
    privacy: "Confidentialité",
    close: "Fermer (refuse les cookies non nécessaires)",
    legend: "Catégories de cookies",
    required: "Nécessaires, toujours actifs",
    requiredHint: "Connexion, sécurité, langue et mémorisation de ce choix.",
    accept: "Accepter",
    refuse: "Refuser",
    save: "Enregistrer",
    customize: "Personnaliser",
    categories: [
      { key: "analytics", label: "Mesure d'audience", hint: "Google Analytics et Google Tag Manager : pages vues, provenance des visites." },
      { key: "marketing", label: "Publicité et réseaux sociaux", hint: "Pixels Meta et TikTok, annonces Google AdSense du blog." },
    ],
  },
  en: {
    title: "Cookies and privacy",
    text: "They measure our audience and, if you agree, personalise ads. Change your mind whenever you like.",
    cookies: "Cookie policy",
    privacy: "Privacy policy",
    close: "Close (refuses non-essential cookies)",
    legend: "Cookie categories",
    required: "Necessary, always on",
    requiredHint: "Sign-in, security, language and remembering this choice.",
    accept: "Accept",
    refuse: "Refuse",
    save: "Save",
    customize: "Customise",
    categories: [
      { key: "analytics", label: "Audience measurement", hint: "Google Analytics and Google Tag Manager: pages viewed, where visits come from." },
      { key: "marketing", label: "Ads and social networks", hint: "Meta and TikTok pixels, Google AdSense ads on the blog." },
    ],
  },
} as const;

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

  const t = /^\/en(\/|$)/.test(pathname) ? TEXTS.en : TEXTS.fr;
  const button = "slate-btn min-h-11 px-3 text-sm sm:px-4";

  /* Barre posée en bas de l'écran, sans voile : la page reste lisible et
     utilisable tant qu'on n'a pas choisi. Elle ne se déplie que pour régler
     catégorie par catégorie. « Accepter » et « Refuser » pèsent autant l'un
     que l'autre. */
  return (
    <div
      role="region"
      aria-labelledby="cookie-title"
      className="theme-slate fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[60] mx-auto max-h-[85dvh] max-w-6xl overflow-y-auto rounded-2xl border border-line bg-paper p-4 text-ink shadow-modal sm:inset-x-5 sm:px-5"
    >
      <div className="lg:flex lg:items-center lg:gap-6">
        <div className="min-w-0 flex-1">
          <h2 id="cookie-title" className="pr-10 text-base font-semibold leading-7 lg:pr-0">{t.title}</h2>
          <p className="mt-1 text-pretty text-sm leading-6 text-ink-soft">
            {t.text}{" "}
            <a href="/legal/cookies" className="whitespace-nowrap text-ink underline underline-offset-2">{t.cookies}</a>
            {" · "}
            <a href="/legal/privacy" className="whitespace-nowrap text-ink underline underline-offset-2">{t.privacy}</a>
          </p>
        </div>
        {custom ? null : (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:flex lg:mt-0 lg:pr-10">
            <button type="button" onClick={() => decide(none)} className={`${button} slate-btn-ghost border-ink`}>{t.refuse}</button>
            <button type="button" onClick={() => decide(all)} className={`${button} slate-btn-ghost border-ink`}>{t.accept}</button>
            <button type="button" onClick={() => setCustom(true)} className={`${button} text-ink underline underline-offset-4`}>{t.customize}</button>
          </div>
        )}
      </div>

      {custom ? (
        <>
          <fieldset className="mt-4 grid gap-3 lg:grid-cols-3">
            <legend className="sr-only">{t.legend}</legend>
            <label className="flex items-start gap-3 rounded-xl border border-line bg-clay px-4 py-3">
              <input type="checkbox" checked disabled className="mt-1 h-5 w-5" />
              <span>
                <span className="block text-sm font-semibold">{t.required}</span>
                <span className="block text-xs text-ink-soft">{t.requiredHint}</span>
              </span>
            </label>
            {t.categories.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-4 py-3 hover:bg-clay">
                <input
                  type="checkbox"
                  checked={choice[c.key]}
                  onChange={(e) => setChoice({ ...choice, [c.key]: e.target.checked })}
                  className="mt-1 h-5 w-5"
                />
                <span>
                  <span className="block text-sm font-semibold">{c.label}</span>
                  <span className="block text-xs text-ink-soft">{c.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button type="button" onClick={() => decide(none)} className={`${button} slate-btn-ghost border-ink`}>{t.refuse}</button>
            <button type="button" onClick={() => decide(all)} className={`${button} slate-btn-ghost border-ink`}>{t.accept}</button>
            <button type="button" onClick={() => decide(choice)} className={`${button} slate-btn-dark col-span-2`}>{t.save}</button>
          </div>
        </>
      ) : null}

      <button
        type="button"
        onClick={() => decide(consent ?? none)}
        aria-label={t.close}
        className="absolute right-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-soft hover:bg-clay hover:text-ink lg:top-1/2 lg:-translate-y-1/2"
      >
        <X aria-hidden="true" className="h-5 w-5" />
      </button>
    </div>
  );
}
