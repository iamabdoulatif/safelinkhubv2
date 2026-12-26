"use client";

import { useState } from "react";
import { SearchField, Segments } from "@/components/ui/Filters";
import Button from "@/components/ui/Button";
import { CATEGORIES, matches, MODULES } from "@/lib/atelier/modules";
import ModuleGrid, { type AtelierText } from "./ModuleGrid";

type Filter = "all" | "available" | "planned";

/** Les quatre familles d'outils, avec recherche et filtre. */
export default function AtelierBoard({ role, routerCount, t }: { role: string; routerCount: number; t: AtelierText }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const shown = MODULES.filter((m) => {
    if (filter === "available" && m.href === null) return false;
    if (filter === "planned" && m.href !== null) return false;
    const { title, text } = t.modules[m.key];
    return matches(query, title, text, t.categories[m.category].title);
  });

  return (
    <>
      <div className="mt-10 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchField label={t.search} placeholder={t.searchPlaceholder} value={query} onChange={setQuery} className="w-full md:max-w-sm" />
        <Segments
          fill
          label={t.filter}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t.all },
            { value: "available", label: t.available },
            { value: "planned", label: t.planned },
          ]}
        />
      </div>

      <div aria-live="polite">
        {shown.length === 0 && (
          <div className="mt-6 rounded-xl border border-dashed border-line-strong px-5 py-10 text-center">
            <p className="text-sm text-ink-soft">{t.noResult}</p>
            <Button variant="outline" className="mt-4" onClick={() => { setQuery(""); setFilter("all"); }}>
              {t.clear}
            </Button>
          </div>
        )}
        {CATEGORIES.map((category) => {
          const keys = shown.filter((m) => m.category === category).map((m) => m.key);
          if (!keys.length) return null;
          return (
            <section key={category} aria-labelledby={`atelier-${category}`} className="mt-8 grid gap-4 border-t border-line pt-6 lg:grid-cols-[14rem_1fr] lg:gap-8">
              <div>
                <h2 id={`atelier-${category}`} className="text-lg font-semibold tracking-tight text-ink">{t.categories[category].title}</h2>
                <p className="mt-1 text-sm text-ink-soft">{t.categories[category].text}</p>
              </div>
              <ModuleGrid keys={keys} role={role} routerCount={routerCount} t={t} />
            </section>
          );
        })}
      </div>
    </>
  );
}
