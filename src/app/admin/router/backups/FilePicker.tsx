import type { ChangeEvent, Ref } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";

/** Choix d'un fichier. Le champ reste atteignable au clavier : un `hidden`
 *  l'en retirait, et l'anneau de focus passe sur le bouton visible. */
export default function FilePicker({
  label,
  accept,
  onChange,
  busy = false,
  inputRef,
}: {
  label: string;
  accept: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  busy?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <label
      className={buttonClass({
        variant: "outline",
        className: "relative has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
      })}
    >
      <input ref={inputRef} type="file" accept={accept} onChange={onChange} disabled={busy} className="sr-only" />
      {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <FileUp aria-hidden="true" className="h-4 w-4" />}
      {busy ? "Envoi en cours…" : label}
    </label>
  );
}
