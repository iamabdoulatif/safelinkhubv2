"use client";

import { openCookieSettings } from "./consent";

/** « Gérer les cookies » : rouvre le panneau de choix, partout où on le pose. */
export default function CookieSettingsButton({ className = "", label = "Gérer les cookies" }: { className?: string; label?: string }) {
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      {label}
    </button>
  );
}
