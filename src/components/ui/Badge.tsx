import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Badge d'état : aplat plein des couleurs d'état de la charte (blanc dessus, de
 * 5,0 à 6,7:1), TOUJOURS un mot. La couleur accélère la lecture d'une colonne,
 * elle ne porte jamais seule l'information.
 */
export type BadgeTone = "ok" | "warn" | "err" | "info" | "neutral";

/** Statut → teinte. Le seul endroit où ce lien est écrit. */
export const BADGE_TONES: Record<BadgeTone, string> = {
  ok: "bg-ok text-white",
  warn: "bg-warn text-white",
  err: "bg-err text-white",
  info: "bg-info text-white",
  neutral: "bg-line text-ink",
};

export default function Badge({
  tone = "neutral",
  icon: Icon,
  className = "",
  children,
}: {
  tone?: BadgeTone;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ${BADGE_TONES[tone]} ${className}`}
    >
      {Icon && <Icon aria-hidden="true" className="h-3 w-3" strokeWidth={2.5} />}
      {children}
    </span>
  );
}
