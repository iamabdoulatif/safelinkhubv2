"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

export default function BackToTop({ label }: { label: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 400);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      /* Lime plutôt qu'anthracite : le bouton flotte AUSSI au-dessus du pied de page,
         qui est anthracite — il y devenait une flèche blanche posée sur rien. */
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      className={`fixed bottom-4 right-4 z-50 flex h-10 w-10 items-center sm:bottom-24 sm:right-6 sm:h-11 sm:w-11 justify-center rounded-full bg-brand text-slate-deep shadow-[0_6px_20px_-6px_rgba(16,22,15,0.45)] transition-opacity duration-300 hover:bg-[#CDE94A] ${
        visible ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0 pointer-events-none"
      }`}
    >
      <ArrowUp className="h-5 w-5" />
    </button>
  );
}
