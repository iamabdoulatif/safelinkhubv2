"use client";

import { useTransition, useState } from "react";
import { cancelPayout } from "@/lib/payment-gateways/payout-actions";

export default function CancelPayoutButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className="btn btn-sm btn-ghost text-err"
        onClick={() => {
          if (!confirm("Annuler ce retrait ? Rien ne sera débité.")) return;
          start(async () => {
            const r = await cancelPayout(id);
            setError(r.ok ? null : (r.error ?? "Échec."));
          });
        }}
      >
        {pending ? "Annulation…" : "Annuler"}
      </button>
      {error && <span role="alert" className="block text-xs text-err">{error}</span>}
    </>
  );
}
