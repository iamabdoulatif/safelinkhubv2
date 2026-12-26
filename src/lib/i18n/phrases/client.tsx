"use client";

import { createContext, useContext, useMemo } from "react";
import type { Locale } from "../config";
import { createTr } from "./translate";

const Context = createContext(createTr(null, "fr"));
export const useTr = () => useContext(Context);

/** Sans ce fournisseur, les composants partagés restent en français. */
export function PhrasesProvider({ phrases, locale, children }: { phrases: Record<string, string> | null; locale: Locale; children: React.ReactNode }) {
  const tr = useMemo(() => createTr(phrases, locale), [phrases, locale]);
  return <Context.Provider value={tr}>{children}</Context.Provider>;
}
