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
        className="btn btn-md btn-outline"
        onClick={() => {
          if (!confirm("Annuler ce retrait ? Rien ne sera débité.")) return;
          start(async () => {
            const r = await cancelPayout(id);
            setError(r.ok ? null : (r.error ?? "Échec."));
          });
        }}
      >
        {pending ? "Annulation…" : "Annuler ce retrait"}
      </button>
      {error && <span role="alert" className="block w-full text-sm text-err">{error}</span>}
    </>
  );
}
