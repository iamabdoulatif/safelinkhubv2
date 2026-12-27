"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { ButtonLoader } from "@/components/FancyLoader";
import { deleteRouter } from "@/lib/mikrotik/actions";
import { useTr } from "@/lib/i18n/phrases/client";

export default function RouterResetButton({
  routerId,
  label,
  confirmLabel,
}: {
  routerId: string;
  label: string;
  confirmLabel?: string;
}) {
  const tr = useTr();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setPending(true);
    setError(null);
    const result = await deleteRouter(routerId);
    setPending(false);
    if (result?.error) {
      setError(result.error);
      setConfirming(false);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-ink-soft">{confirmLabel ?? tr("Confirmer la suppression")} ?</span>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={pending}
          className="btn btn-sm btn-destructive"
        >
          {pending ? <ButtonLoader size="sm" color="white" /> : tr("Oui, supprimer")}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={pending}
          className="rounded-lg border border-line-soft px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-clay"
        >
          {tr("Annuler")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-sm text-err">{tr(error)}</span>}
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="flex items-center gap-1.5 rounded-lg border border-err px-3 py-1.5 text-sm font-medium text-err hover:bg-err-soft"
      >
        <Trash2 className="h-4 w-4" />
        {label}
      </button>
    </div>
  );
}
