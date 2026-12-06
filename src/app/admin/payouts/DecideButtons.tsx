"use client";

import { useState, useTransition } from "react";
import { decidePayout } from "@/lib/payment-gateways/payout-actions";

export default function DecideButtons({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (decision: "approve" | "reject") => {
    let reason = "";
    if (decision === "reject") {
      const r = prompt("Motif du refus (envoyé à l'organisateur) :");
      if (r === null) return;
      reason = r;
    } else if (!confirm("Approuver ce retrait ? Il sera exécuté après la réserve (1 h si score < 30, sinon 24 h).")) {
      return;
    }
    start(async () => {
      const res = await decidePayout(id, decision, reason);
      setError(res.ok ? null : (res.error ?? "Échec."));
    });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => run("approve")} className="btn btn-sm btn-primary">Approuver</button>
      <button type="button" disabled={pending} onClick={() => run("reject")} className="btn btn-sm btn-ghost text-err">Refuser</button>
      {error && <span role="alert" className="w-full text-xs text-err">{error}</span>}
    </div>
  );
}
