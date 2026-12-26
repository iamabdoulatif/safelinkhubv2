"use client";

import { useState, type ReactNode } from "react";
import { Check, Clock, LayoutDashboard, Plus, Receipt, Router, Save, Trash2, TriangleAlert, Users } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { SearchField, Segments } from "@/components/ui/Filters";
import { Field, Input, Select } from "@/components/ui/Field";
import ExpenseRow from "../expenses/ExpenseRow";

/*
 * Le kit d'interface, avec les VRAIS composants : si l'un d'eux change, cette
 * page change avec lui. Une planche dessinée à part aurait menti en un mois.
 */

const COLORS: { group: string; use: string; items: { name: string; token: string; hex: string; dark?: boolean }[] }[] = [
  {
    group: "Marque",
    use: "L’orange pour agir et dire « vous êtes ici », toujours sous un texte noir. Le noir pour la structure. Le violet pour l’aide.",
    items: [
      { name: "Orange", token: "bg-brand", hex: "#FF6A13" },
      { name: "Noir", token: "bg-slate-deep", hex: "#17121C", dark: true },
      { name: "Orange encre", token: "bg-brand-deep", hex: "#B23A00", dark: true },
      { name: "Lilas gris", token: "bg-slate-deep-soft", hex: "#B8AFC4" },
      { name: "Violet", token: "bg-info", hex: "#5B2BD6", dark: true },
    ],
  },
  {
    group: "États",
    use: "Réservées aux badges, aux voyants et aux messages. Toujours pleines, texte blanc dessus.",
    items: [
      { name: "Sain", token: "bg-ok", hex: "#15803D", dark: true },
      { name: "À surveiller", token: "bg-warn", hex: "#8A5A00", dark: true },
      { name: "En panne", token: "bg-err", hex: "#C8102E", dark: true },
      { name: "Conseil", token: "bg-info", hex: "#5B2BD6", dark: true },
    ],
  },
  {
    group: "Surfaces",
    use: "Le papier porte le contenu, l’argile le fond et le survol, la ligne sépare.",
    items: [
      { name: "Papier", token: "bg-paper", hex: "#FFFFFF" },
      { name: "Argile", token: "bg-clay", hex: "#F5F3F7" },
      { name: "Ligne", token: "bg-line", hex: "#E4E0E9" },
    ],
  },
];

const TYPE = [
  { name: "Titre de page", spec: "24 · 600", className: "text-2xl font-semibold tracking-tight" },
  { name: "Titre de section", spec: "15 · 600", className: "text-[15px] font-semibold" },
  { name: "Corps", spec: "14 · 400", className: "text-sm" },
  { name: "Aide et détail", spec: "13 · 400", className: "text-[13px] text-ink-soft" },
  { name: "Badge", spec: "12 · 600", className: "text-xs font-semibold" },
];

const SIZES = [
  { name: "sm", height: "32 px", phone: "40 px", className: "h-8" },
  { name: "md", height: "40 px", phone: "44 px", className: "h-10" },
  { name: "lg", height: "48 px", phone: "48 px", className: "h-12" },
];

function Section({ id, title, rule, children }: { id: string; title: string; rule: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 border-t border-line pt-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <div>
        <h2 id={id} className="text-[15px] font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-[13px] leading-5 text-ink-soft">{rule}</p>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  );
}

const card = "rounded-xl border border-line bg-paper";

export default function UiKit() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "todo" | "ok">("all");

  return (
    <div className="animate-fade-in-up space-y-8 pb-20">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Kit d’interface</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-soft">
          Les couleurs, les tailles et les composants de la console, tels qu’ils servent dans les pages.
        </p>
      </header>

      <Section id="kit-couleurs" title="Couleurs" rule="Des aplats, jamais de dégradé ni de teinte transparente. La couleur accompagne un mot, elle ne le remplace pas.">
        {COLORS.map((group) => (
          <div key={group.group}>
            <h3 className="text-sm font-semibold text-ink">{group.group}</h3>
            <p className="text-[13px] leading-5 text-ink-soft">{group.use}</p>
            <ul role="list" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
              {group.items.map((color) => (
                <li key={color.token} className={`flex h-20 flex-col justify-end rounded-xl border border-line p-3 ${color.token} ${color.dark ? "text-white" : "text-ink"}`}>
                  <span className="text-[13px] font-semibold">{color.name}</span>
                  <span className="text-xs">{color.hex}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section id="kit-tailles" title="Tailles" rule="Trois hauteurs pour tout ce qui se touche. Sous 640 px, elles grandissent pour le pouce.">
        <ul role="list" className={`${card} divide-y divide-line`}>
          {SIZES.map((size) => (
            <li key={size.name} className="flex items-center gap-4 px-4 py-3">
              <span aria-hidden="true" className={`w-16 rounded-lg bg-brand ${size.className}`} />
              <span className="w-8 text-sm font-semibold text-ink">{size.name}</span>
              <span className="text-[13px] text-ink-soft">{size.height}, {size.phone} sur téléphone</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 text-[13px] text-ink">
          <span className={`${card} grid h-16 w-28 place-items-center !rounded-lg`}>Champ, 8</span>
          <span className={`${card} grid h-16 w-28 place-items-center`}>Carte, 12</span>
          <span className={`${card} grid h-16 w-28 place-items-center !rounded-2xl`}>Bandeau, 16</span>
          <span className={`${card} grid h-16 w-28 place-items-center !rounded-full`}>Badge</span>
        </div>
      </Section>

      <Section id="kit-typo" title="Typographie" rule="La police du système, cinq tailles, deux graisses. Les chiffres en colonnes sont à chasse fixe.">
        <ul role="list" className={`${card} divide-y divide-line`}>
          {TYPE.map((type) => (
            <li key={type.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
              <span className={`text-ink ${type.className}`}>{type.name}</span>
              <span className="text-xs tabular-nums text-ink-soft">{type.spec}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="kit-boutons" title="Boutons" rule="Un seul bouton lime par zone. Le verbe dit ce qui va se passer. Une suppression demande toujours confirmation.">
        <div className="flex flex-wrap gap-2">
          <Button><Save aria-hidden="true" className="h-4 w-4" />Sauvegarder</Button>
          <Button variant="secondary">Suivre</Button>
          <Button variant="outline">Simuler</Button>
          <Button variant="ghost">Voir plus</Button>
          <Button variant="destructive">Tout remplacer</Button>
          <Button disabled>Indisponible</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline">Petit</Button>
          <Button size="md" variant="outline">Moyen</Button>
          <Button size="lg" variant="outline">Grand</Button>
          <Button size="sm" variant="ghost" className="btn-icon" aria-label="Supprimer (exemple)"><Trash2 aria-hidden="true" className="h-4 w-4" /></Button>
          <Button size="md" className="btn-icon" aria-label="Ajouter (exemple)"><Plus aria-hidden="true" className="h-4 w-4" /></Button>
        </div>
      </Section>

      <Section id="kit-filtres" title="Recherche et filtres" rule="La recherche d’abord, puis des filtres exclusifs avec leur nombre. Le voyant ne s’allume que s’il reste quelque chose à faire.">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchField label="Rechercher (exemple)" value={query} onChange={setQuery} placeholder="Nom ou modèle" className="md:flex-1" />
          <Segments
            label="Filtrer (exemple)"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Tous", count: 13 },
              { value: "todo", label: "À faire", count: 2, tone: "warn" },
              { value: "ok", label: "À jour", count: 11, tone: "ok" },
            ]}
            className="self-start md:self-auto"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="kit-champ" label="Champ" hint="L’aide se lit avant la saisie.">
            <Input placeholder="ZONE-A" />
          </Field>
          <Field id="kit-erreur" label="Champ en erreur" error="Choisissez un routeur en ligne.">
            <Select defaultValue=""><option value="">Choisir…</option></Select>
          </Field>
        </div>
      </Section>

      <Section id="kit-badges" title="Badges de tableau" rule="Quatre états et un neutre. Dans une colonne, ils s’alignent à gauche et gardent la même hauteur.">
        <div className="flex flex-wrap gap-2">
          <Badge tone="ok" icon={Check}>À jour</Badge>
          <Badge tone="warn" icon={Clock}>En retard</Badge>
          <Badge tone="err" icon={TriangleAlert}>Aucune copie</Badge>
          <Badge tone="info">Prévu</Badge>
          <Badge>Retiré</Badge>
        </div>
      </Section>

      <Section id="kit-navigation" title="Navigation" rule="Le rail compact garde une icône et un mot par métier. Il s’active avec le bouton en haut du menu, sur ordinateur.">
        <div aria-hidden="true" className={`${card} flex w-24 flex-col gap-1 p-1.5`}>
          {[
            { icon: LayoutDashboard, label: "Accueil", on: false },
            { icon: Router, label: "Réseau", on: true },
            { icon: Users, label: "Clients", on: false },
            { icon: Receipt, label: "Finance", on: false },
          ].map(({ icon: Icon, label, on }) => (
            <span key={label} className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] leading-tight ${on ? "bg-brand font-semibold text-ink" : "font-medium text-ink-soft"}`}>
              <Icon className="h-5 w-5" />
              {label}
            </span>
          ))}
        </div>
      </Section>

      <Section id="kit-depense" title="Ligne de dépense" rule="Une teinte par catégorie, le nom écrit, le montant à droite. Les lignes se rangent par mois avec leur total.">
        <ul role="list" className={`${card} divide-y divide-line overflow-hidden`}>
          <ExpenseRow category="Internet / Bande passante" label="Internet / Bande passante" detail="22 déc. · Abonnement fibre" amount="45 000 F" />
          <ExpenseRow category="Électricité" label="Électricité" detail="18 déc." amount="12 500 F" />
          <ExpenseRow category="Équipement" label="Équipement" detail="9 déc. · Deux bornes extérieures" amount="86 000 F" />
          <ExpenseRow category="Salaires" label="Salaires" detail="1 déc." amount="120 000 F" />
        </ul>
      </Section>
    </div>
  );
}
