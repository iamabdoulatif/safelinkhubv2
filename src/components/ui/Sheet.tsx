"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Panneau d'action : feuille qui monte du bas sur téléphone (le pouce y est
 * déjà), volet à droite au-delà de 640 px.
 *
 * `<dialog>` natif et `showModal()` : le navigateur tient le focus dans le
 * panneau, rend le fond inerte et place le tout AU-DESSUS de la page, y
 * compris de la bulle d'assistance qui recouvrait les anciens panneaux.
 *
 * À monter seulement quand il est ouvert : `{open && <Sheet …>}`.
 */
export default function Sheet({
  label,
  header,
  wide = false,
  onClose,
  children,
}: {
  label: string;
  header: ReactNode;
  /** Formulaires longs : 48 rem au lieu de 28. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={(event) => {
        // Le parent décide : sans cela, le navigateur fermerait sans démonter.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Un clic sur le voile a le <dialog> pour cible, hors de son cadre.
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const inside =
          event.clientX >= box.left && event.clientX <= box.right &&
          event.clientY >= box.top && event.clientY <= box.bottom;
        if (!inside) onClose();
      }}
      className={`theme-slate console fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-2xl border-t border-line bg-paper p-0 text-ink shadow-modal backdrop:bg-ink/50 open:flex motion-safe:animate-[fade-slide-up_0.2s_ease-out] sm:inset-y-0 sm:left-auto sm:right-0 sm:h-dvh sm:max-h-dvh sm:rounded-none sm:border-l sm:border-t-0 sm:motion-safe:animate-[slide-in-right_0.2s_ease-out] ${wide ? "sm:w-[min(48rem,92vw)]" : "sm:w-[28rem]"}`}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line py-3 pl-4 pr-2 sm:pl-6 sm:pr-4">
        <div className="min-w-0 flex-1">{header}</div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="grid h-11 w-11 shrink-0 place-items-center self-start rounded-full text-ink-soft hover:bg-clay hover:text-ink"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:px-6">
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
