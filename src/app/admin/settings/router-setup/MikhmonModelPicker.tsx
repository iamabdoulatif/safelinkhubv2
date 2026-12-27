import ChoiceCards from "@/components/ui/ChoiceCards";
import { mikhmonModels, type MikhmonModel } from "@/lib/mikrotik/mikhmon-models";
import { useTr } from "@/lib/i18n/phrases/client";

export default function MikhmonModelPicker({ model, setModel }: {
  model: MikhmonModel;
  setModel: (model: MikhmonModel) => void;
}) {
  const tr = useTr();
  return (
    <div className="min-w-0">
      <h4 id="mikhmon-interface" className="text-sm font-semibold text-ink">{tr("Interface MikHmon")}</h4>
      <p className="mb-3 mt-0.5 text-sm text-ink-soft">
        {tr("Si MikHmon est déjà installé, il garde son interface actuelle.")}
      </p>
      <ChoiceCards
        name="mikhmonModel"
        aria-labelledby="mikhmon-interface"
        className="lg:grid-cols-3"
        value={model}
        onChange={setModel}
        options={mikhmonModels.map((m) => ({ value: m.id, title: tr(m.label), text: tr(m.detail) }))}
      />
    </div>
  );
}
