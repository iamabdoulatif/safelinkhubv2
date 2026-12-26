"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { deverrouiller, useOuvertureNoura } from "./noura-ecran";
import { AGENT_UI, NOURA, UI, type AssistantUiLocale } from "./support-chat-ui";

/* Le panneau n'est TÉLÉCHARGÉ qu'à la première ouverture.
 *
 * Ce composant est monté par le layout racine, donc présent sur le portail
 * captif — servi derrière le walled-garden à des téléphones qui n'ont pas
 * encore payé leur connexion. Y envoyer la conversation entière, son flux et
 * ses icônes pour un bouton qui ne s'y affiche même pas serait payé en data
 * par le client. Ici, seul le bouton voyage. */
const SupportChatPanel = dynamic(() => import("./SupportChatPanel"), { ssr: false });

/** Le chemin dit la langue, et dit aussi où l'assistant n'a rien à faire. */
export function readPath(pathname: string): { locale: AssistantUiLocale; hidden: boolean } {
  const english = pathname === "/en" || pathname.startsWith("/en/");
  const route = english ? pathname.slice(3) : pathname;
  return {
    locale: english ? "en" : "fr",
    /* Ni dans l'administration (on y travaille, on n'y découvre pas le
       produit), ni sur le portail captif, ni sur les écrans de connexion. */
    hidden: /^\/(?:admin|portal|auth)(?:\/|$)/.test(route),
  };
}

/**
 * Le bouton public n'apparaît que si l'assistant est configuré sur le serveur.
 * Une fois disponible, on ne redemande plus : une panne passagère au réveil du
 * téléphone ferait disparaître le bouton, et chaque page un appel de plus.
 */
function usePublicAvailability(enabled: boolean) {
  const [available, setAvailable] = useState(false);
  const chercher = enabled && !available;
  useEffect(() => {
    if (!chercher) return;
    const controller = new AbortController();
    async function check() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/chat", {
          cache: "no-store", credentials: "omit", redirect: "error",
          signal: controller.signal,
        });
        if (response.ok && (await response.json())?.available === true) setAvailable(true);
      } catch {
        // Hors ligne : nouvel essai à la minute ou au retour sur la page.
      }
    }
    void check();
    const essai = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(essai);
      document.removeEventListener("visibilitychange", check);
    };
  }, [chercher]);
  return available;
}

/** L'auto-setup : Noura y apparaît d'elle-même, à toutes les étapes. */
export const dansParcours = (pathname: string) => /^\/admin\/settings\/router-setup(\/|$)/.test(pathname);

/** `agent` = la langue de l'espace client : monté par le layout d'administration. */
export default function SupportChat({ agent }: { agent?: AssistantUiLocale }) {
  const pathname = usePathname() ?? "/";
  const path = readPath(pathname);
  const locale = agent ?? path.locale;
  const hidden = !agent && path.hidden;
  const parcours = Boolean(agent) && dansParcours(pathname);
  /** Ce que l'utilisateur a décidé ; `null` : rien encore, la page décide. */
  const [choix, setChoix] = useState<boolean | null>(null);
  const open = choix ?? parcours;
  /* Une fois ouvert, le panneau reste MONTÉ : le refermer ne doit pas effacer
     la conversation en cours. */
  const [monte, setMonte] = useState(false);
  if (open && !monte) setMonte(true);
  const bouton = useRef<HTMLButtonElement>(null);
  const ouvrir = useCallback(() => setChoix(true), []);
  useOuvertureNoura(Boolean(agent), ouvrir);

  const available = usePublicAvailability(!agent && !hidden && !open);
  if (hidden || (!agent && !open && !available)) return null;
  const t = agent ? AGENT_UI[locale] : UI[locale];

  return (
    /* La peau Slate est posée par chaque page publique, pas par le layout
       racine : sans elle ici, le bouton sortirait en moutarde Bitume au lieu
       du lime du produit. */
    <div className="theme-slate">
      {/* Espace client, sous lg : le bouton prend la place libre à droite de la
          barre du haut. En bulle, il recouvrait les boutons des listes. */}
      <button
        ref={bouton}
        type="button"
        hidden={open}
        onClick={() => {
          // Noura parle la première : le son se débloque dans ce geste, avant même que la conversation soit chargée.
          deverrouiller();
          ouvrir();
        }}
        aria-label={t.open}
        aria-expanded={open}
        className={`fixed flex items-center justify-center rounded-full bg-brand text-ink ${
          agent
            ? "right-2.5 top-1.5 z-30 h-11 w-11 lg:bottom-6 lg:right-6 lg:top-auto lg:h-14 lg:w-14 lg:shadow-menu"
            : "bottom-[calc(1.5rem+env(safe-area-inset-bottom))] right-6 z-50 h-14 w-14 shadow-menu"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
        <img src={NOURA} alt="" width={56} height={56} className="h-full w-full rounded-full border-2 border-brand" />
        {/* Un visage seul en haut à droite passerait pour le menu du compte. */}
        <span className={`absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-brand ${agent ? "h-5 w-5 lg:h-6 lg:w-6" : "h-6 w-6"}`}>
          <MessageCircle aria-hidden="true" className={agent ? "h-3 w-3 lg:h-3.5 lg:w-3.5" : "h-3.5 w-3.5"} />
        </span>
      </button>

      {monte && (
        <SupportChatPanel
          open={open}
          locale={locale}
          agent={Boolean(agent)}
          parcours={parcours}
          onClose={() => {
            setChoix(false);
            requestAnimationFrame(() => bouton.current?.focus());
          }}
        />
      )}
    </div>
  );
}
