"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { errorClass } from "@/components/auth/form-classes";
import type { Locale } from "@/lib/i18n/config";

type TurnstileApi = {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
};

/**
 * Cadre anti-robot Cloudflare. Il ajoute lui-même au formulaire le champ caché
 * « cf-turnstile-response », vérifié côté serveur (lib/auth/turnstile.ts).
 *
 * `attempt` = l'état rendu par l'action : un jeton ne sert qu'UNE fois, le cadre
 * est donc refait après chaque envoi refusé.
 */
export default function Turnstile({
  siteKey,
  action,
  locale,
  attempt,
  onVerified,
}: {
  siteKey: string;
  action: "login" | "signup";
  locale: Locale;
  attempt: unknown;
  onVerified: (ok: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    const el = box.current;
    if (!ready || !api || !el) return;
    onVerified(false);
    const id = api.render(el, {
      sitekey: siteKey,
      action,
      language: locale,
      theme: "light",
      // « flexible » exige 300 px ; en dessous (petits téléphones), le format étroit.
      size: el.clientWidth < 300 ? "compact" : "flexible",
      callback: () => onVerified(true),
      "expired-callback": () => onVerified(false),
      "error-callback": () => onVerified(false),
    });
    return () => api.remove(id);
  }, [ready, siteKey, action, locale, attempt, onVerified]);

  return (
    <div>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setReady(true)}
        onError={() => setBlocked(true)}
      />
      {/* Marge négative : sans elle, un téléphone de 360 px n'offre que 278 px. */}
      <div ref={box} className={blocked ? "hidden" : "-mx-3 min-h-[65px] sm:mx-0"} />
      {blocked && (
        <p role="alert" className={errorClass}>
          {locale === "en"
            ? "The anti-robot check could not load. Turn off your ad blocker, then reload the page."
            : "La vérification anti-robot n'a pas pu se charger. Désactivez votre bloqueur de publicité, puis rechargez la page."}
        </p>
      )}
    </div>
  );
}
