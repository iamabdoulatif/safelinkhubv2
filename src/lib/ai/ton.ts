/**
 * L'émotion d'une réponse. Le modèle l'écrit en tête, « [ton:joie] » ; elle est
 * retirée du texte et choisit la voix. Oubliée ou inconnue : la voix habituelle.
 */
export const TONS = ["joie", "curiosite", "calme"] as const;
export type Ton = (typeof TONS)[number];

export const lireTonConnu = (v: unknown): Ton | undefined => TONS.find((t) => t === v);

export function separerTon(brut: string): { texte: string; ton?: Ton } {
  let ton: Ton | undefined;
  const texte = brut.replace(/[ \t]*\[\s*ton\s*:\s*(\p{L}*)\s*\][ \t]*/giu, (_, mot: string) => {
    ton ??= lireTonConnu(mot.toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""));
    return " ";
  });
  return { texte: texte.trim(), ...(ton ? { ton } : {}) };
}
