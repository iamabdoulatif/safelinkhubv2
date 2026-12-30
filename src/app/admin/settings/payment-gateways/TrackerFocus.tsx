"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Après l'envoi, le suivi prend la place du formulaire : sur téléphone, on se
// retrouverait au milieu de la page suivante. Le formulaire lève ce drapeau, le
// suivi qui apparaît ensuite se montre et prend le focus.
let expected = false;
export const announceTracker = () => {
  expected = true;
};

export default function TrackerFocus({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expected) return;
    expected = false;
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="scroll-mt-24 outline-none!">
      {children}
    </div>
  );
}
