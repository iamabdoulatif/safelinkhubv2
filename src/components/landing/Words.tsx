import type { CSSProperties } from "react";

/**
 * Titre découpé en mots, pour les faire entrer l'un après l'autre (`.mots`
 * dans globals.css). Rendu serveur : sans JavaScript ou en mouvement réduit, le
 * texte est simplement là. Les mots restent du vrai texte séparé par de vrais
 * espaces, donc lisible tel quel par un lecteur d'écran.
 *
 * `marker` : le passage que le surligneur citron vient souligner.
 */
export default function Words({ text, marker, from = 0 }: { text: string; marker?: string; from?: number }) {
  const start = marker ? text.indexOf(marker) : -1;
  const parts = start < 0 ? [{ text, marked: false }] : [
    { text: text.slice(0, start), marked: false },
    { text: marker!, marked: true },
    { text: text.slice(start + marker!.length), marked: false },
  ];
  let index = from;
  return parts.map((part, p) => {
    // Seul l'espace ordinaire sépare : l'insécable de « mois ? » garde le signe avec son mot.
    const words = part.text.split(" ").map((word, w) => {
      const span = word ? (
        <span key={`${p}-${w}`} className="mot" style={{ "--m": index++ } as CSSProperties}>
          {word}
        </span>
      ) : null;
      return w ? [" ", span] : span;
    });
    return part.marked ? (
      <span key={p} className="surligne" style={{ "--m": index } as CSSProperties}>
        {words}
      </span>
    ) : (
      words
    );
  });
}
