"use client";

import { useEffect, useRef } from "react";

/**
 * Comportement minimal d'une modale ouverte : Échap la ferme et la page de
 * fond ne défile plus sous le doigt. Seize modales du SaaS n'avaient ni l'un
 * ni l'autre — sur mobile, le fond glissait pendant la saisie et rien ne
 * fermait la fenêtre au clavier.
 */
export function useDismiss(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);
}
