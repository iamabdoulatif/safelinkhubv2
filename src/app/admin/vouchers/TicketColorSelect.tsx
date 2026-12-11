"use client";

import { TICKET_COLORS } from "@/lib/vouchers/ticket-templates";

/** Couleur des tickets choisie par son NOM et son code (« Bleu roi — #1D4ED8 »). */
export default function TicketColorSelect({
  value,
  onChange,
  className = "",
}: {
  value: string;
  onChange: (hex: string) => void;
  className?: string;
}) {
  const hex = value.toUpperCase();
  const known = TICKET_COLORS.some((c) => c.hex === hex);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 sm:inline-flex sm:flex-none">
      <span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-md border border-line" style={{ background: hex }} />
      <select value={hex} onChange={(e) => onChange(e.target.value)} aria-label="Couleur des tickets" className={className}>
        {!known && <option value={hex}>Couleur personnalisée — {hex}</option>}
        {TICKET_COLORS.map((c) => (
          <option key={c.hex} value={c.hex}>
            {c.name} — {c.hex}
          </option>
        ))}
      </select>
    </span>
  );
}
