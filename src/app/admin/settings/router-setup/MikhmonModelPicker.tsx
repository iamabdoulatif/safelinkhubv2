import { Check } from "lucide-react";
import { mikhmonModels, type MikhmonModel } from "@/lib/mikrotik/mikhmon-models";

export default function MikhmonModelPicker({ model, setModel }: {
  model: MikhmonModel;
  setModel: (model: MikhmonModel) => void;
}) {
  return (
    <fieldset className="mt-5 min-w-0">
      <legend className="text-base font-bold tracking-tight text-ink">Interface MikHmon</legend>
      <p className="mt-1 text-sm text-ink-soft">
        Choisissez une interface pour la nouvelle installation. Si MikHmon est déjà installé, il conservera son interface.
      </p>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {mikhmonModels.map(option => {
          const active = model === option.id;
          return (
            <label
              key={option.id}
              // Les couleurs de la grille des ventes : vert profond et citron pour le choix fait.
              className={`relative flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${active
                ? "border-slate-deep bg-slate-deep"
                : "border-line bg-paper hover:border-brand-deep"}`}
            >
              <input
                type="radio"
                className="sr-only"
                name="mikhmonModel"
                value={option.id}
                checked={active}
                onChange={() => setModel(option.id)}
              />
              <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${active ? "border-brand bg-brand" : "border-line-strong"}`}>
                {active && <Check className="size-3.5 text-ink" strokeWidth={3} />}
              </span>
              <span>
                <span className={`block text-sm font-bold ${active ? "text-white" : "text-ink"}`}>{option.label}</span>
                <span className={`mt-1 block text-sm leading-snug ${active ? "text-slate-deep-soft" : "text-ink-soft"}`}>{option.detail}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
