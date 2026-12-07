"use client";

import { useEffect, type ReactNode } from "react";

// La section #retrait arrive en streaming (Suspense) et le solde GeniusPay
// au-dessus d'elle aussi : un simple lien d'ancre tombe à côté quand on clique
// avant la fin du chargement. On suit donc la cible quelques secondes et on la
// réaligne si la page bouge — sauf si l'utilisateur fait défiler lui-même.

const FOLLOW_MS = 4000;

function followPayoutSection() {
  const until = Date.now() + FOLLOW_MS;
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  const events = ["wheel", "touchmove", "keydown"] as const;
  events.forEach((e) => window.addEventListener(e, stop, { passive: true }));

  const tick = () => {
    if (stopped || Date.now() > until) {
      events.forEach((e) => window.removeEventListener(e, stop));
      return;
    }
    const el = document.getElementById("retrait");
    if (el) {
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      if (Math.abs(el.getBoundingClientRect().top - margin) > 4) el.scrollIntoView({ block: "start" });
    }
    requestAnimationFrame(tick);
  };
  tick();
}

export default function ScrollToPayout({ className, children }: { className?: string; children: ReactNode }) {
  useEffect(() => {
    if (window.location.hash === "#retrait") followPayoutSection();
  }, []);
  return (
    <a
      href="#retrait"
      className={className}
      onClick={(e) => {
        e.preventDefault();
        history.replaceState(null, "", "#retrait");
        followPayoutSection();
      }}
    >
      {children}
    </a>
  );
}
