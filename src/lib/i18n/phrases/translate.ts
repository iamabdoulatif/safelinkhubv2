import type { Locale } from "../config";

/** `tr("Lecture de {0}", [nom])` : le français est la clé, et le repli quand la traduction manque. */
export type Tr = ((fr: string | null | undefined, args?: readonly unknown[]) => string) & { locale: string };

const fill = (text: string, args: readonly unknown[]) => text.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ""));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SENTENCE = /(?<=[.!?]) (?=[\p{Lu}«])/u;

/**
 * `phrases` absent = français, rendu tel quel. Sinon la phrase exacte, puis les
 * phrases à trous : les messages du serveur arrivent déjà remplis
 * (« HSPT-1 redémarre »), et leur modèle est retrouvé ici.
 */
export function createTr(phrases: Record<string, string> | null, locale: Locale): Tr {
  let models: { re: RegExp; order: number[]; en: string }[] | null = null;
  function find(key: string): string | undefined {
    if (!phrases) return undefined;
    if (Object.hasOwn(phrases, key)) return phrases[key];
    models ??= Object.entries(phrases)
      // Assez de texte fixe pour ne pas avaler un nom ou une valeur du client.
      .filter(([fr]) => /\{\d\}/.test(fr) && fr.replace(/\{\d\}/g, "").trim().length > 5)
      .sort(([a], [b]) => b.replace(/\{\d\}/g, "").length - a.replace(/\{\d\}/g, "").length)
      .map(([fr, en]) => ({ re: new RegExp(`^${fr.split(/\{\d\}/).map(escape).join("([\\s\\S]*?)")}$`), order: [...fr.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])), en }));
    for (const { re, order, en } of models) {
      const m = re.exec(key);
      // Un trou qui avale une phrase entière : c'est un message composé, traité plus bas.
      if (!m || m.slice(1).some((arg) => SENTENCE.test(arg))) continue;
      const args: string[] = [];
      order.forEach((n, i) => (args[n] = tr(m[i + 1])));
      return fill(en, args);
    }
    // Un message fait de plusieurs phrases : chacune à son tour.
    const parts = key.split(SENTENCE);
    return parts.length > 1 ? parts.map((part) => tr(part)).join(" ") : undefined;
  }
  function tr(fr: string | null | undefined, args: readonly unknown[] = []): string {
    if (!fr) return "";
    if (!phrases) return fill(fr, args);
    const [, before, key, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(fr)!;
    // Les espaces insécables du français ne font pas une autre phrase.
    const plain = key.replace(/\s+/g, " ");
    const en = args.length ? phrases[plain] : find(plain);
    // « mot : » prend une espace en français, pas en anglais.
    return (en?.startsWith(":") ? "" : before) + fill(en ?? key, args) + after;
  }
  return Object.assign(tr, { locale: locale === "en" ? "en-GB" : "fr-FR" });
}

/** « 2 jours — 500 XOF » : seule la durée se traduit ; « 1 mois », invariable, a sa phrase au singulier. */
export const trDuration = (tr: Tr, label: string) =>
  label.replace(/^(\d+) (\p{L}+)/u, (duration, amount, unit) => {
    const whole = tr(duration);
    return whole !== duration ? whole : `${amount} ${tr(unit)}`;
  });
