/** Le « Hub Badge », dessiné ici pour que son port suive la peau de l'écran :
 *  lime sur le site public, orange dans la console (--slh-accent). */
export function LogoMark({ dark = false, className = "" }: { dark?: boolean; className?: string }) {
  const trait = dark ? "#FFFFFF" : "#151515";
  return (
    <svg viewBox="0 0 84 82" fill="none" aria-hidden="true" className={className}>
      <path d="M2 2H19.5V63.5H40V80H2V2Z" strokeWidth="4" stroke={trait} />
      <path d="M66 2H82V80H66V2Z" strokeWidth="4" stroke={trait} />
      <rect x="20.5" y="36" width="45" height="10" style={{ fill: "var(--slh-accent, #D5F43B)" }} stroke={trait} />
      <path d="M35.37 40.85 43.85 32.37 51.63 40.15 43.15 48.63Z" style={{ fill: "var(--slh-accent, #D5F43B)" }} stroke={trait} />
    </svg>
  );
}

export default function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 ${dark ? "text-white" : "text-slate-deep"}`}>
      <LogoMark dark={dark} className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
      <span translate="no" className="font-display text-lg font-extrabold tracking-tight max-[359px]:sr-only sm:text-xl">SafeLinkHub</span>
    </span>
  );
}
