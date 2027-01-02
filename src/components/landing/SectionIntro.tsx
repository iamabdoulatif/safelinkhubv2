import Words from "./Words";

/* En-tête de section : gros titre dont les mots arrivent un à un, passage
 * surligné, chapeau. L'étiquette au-dessus du titre est facultative : sur la
 * landing elle répétait le titre (« FAQ » / « Questions fréquentes »), et la
 * section porte déjà son nom en aria-label. */
export default function SectionIntro({
  eyebrow,
  title,
  marker,
  lead,
  align = "center",
  dark = false,
}: {
  eyebrow?: string;
  title: string;
  /** Passage du titre à surligner. */
  marker?: string;
  lead?: string;
  align?: "center" | "left";
  dark?: boolean;
}) {
  return (
    <div className={`reveal mots ${align === "center" ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}`}>
      {eyebrow ? (
        <span className={`slate-eyebrow mb-5 ${dark ? "border-slate-deep-line bg-transparent text-slate-deep-soft" : ""}`}>{eyebrow}</span>
      ) : null}
      <h2 className={`lp-h2 ${dark ? "text-white" : "text-ink"}`}>
        <Words text={title} marker={dark ? undefined : marker} />
      </h2>
      {lead ? (
        <p className={`suite lp-lead mt-5 ${align === "center" ? "mx-auto" : ""} max-w-[58ch] ${dark ? "text-slate-deep-soft" : "text-ink-soft"}`}>{lead}</p>
      ) : null}
    </div>
  );
}
