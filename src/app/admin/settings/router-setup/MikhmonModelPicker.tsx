import ChoiceCards from "@/components/ui/ChoiceCards";
import { mikhmonModels, type MikhmonModel } from "@/lib/mikrotik/mikhmon-models";

export default function MikhmonModelPicker({ model, setModel }: {
  model: MikhmonModel;
  setModel: (model: MikhmonModel) => void;
}) {
  return (
    <div className="min-w-0">
      <h4 id="mikhmon-interface" className="text-sm font-semibold text-ink">Interface MikHmon</h4>
      <p className="mb-3 mt-0.5 text-sm text-ink-soft">
        Si MikHmon est déjà installé, il garde son interface actuelle.
      </p>
      <ChoiceCards
        name="mikhmonModel"
        aria-labelledby="mikhmon-interface"
        className="lg:grid-cols-3"
        value={model}
        onChange={setModel}
        options={mikhmonModels.map((m) => ({ value: m.id, title: m.label, text: m.detail }))}
      />
    </div>
  );
}
