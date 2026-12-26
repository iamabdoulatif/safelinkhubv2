import "server-only";
import { getLocale } from "../server";
import { PhrasesProvider } from "./client";
import { createTr } from "./translate";

const load = async () => {
  const locale = await getLocale();
  return { locale, phrases: locale === "en" ? (await import("./en")).phrasesEn : null };
};

export const getTr = async () => {
  const { phrases, locale } = await load();
  return createTr(phrases, locale);
};

export default async function Phrases({ children }: { children: React.ReactNode }) {
  return <PhrasesProvider {...await load()}>{children}</PhrasesProvider>;
}
