"use client";

import { useState, useTransition } from "react";
import { decidePayout, resolveUnknownPayout } from "@/lib/payment-gateways/payout-actions";

/** Retrait au sort inconnu : le superadmin a regardé chez le fournisseur et tranche. */
export function ResolveButtons({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (paid: boolean) => {
    const question = paid
      ? "Confirmez-vous avoir vu ce retrait VERSÉ dans le tableau de bord du fournisseur ?"
      : "Confirmez-vous que RIEN n'a été versé ? L'organisateur pourra refaire une demande.";
    if (!confirm(question)) return;
    start(async () => {
      const res = await resolveUnknownPayout(id, paid);
      setError(res.ok ? null : (res.error ?? "Échec."));
    });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => run(true)} className="btn btn-sm btn-primary">Versé</button>
      <button type="button" disabled={pending} onClick={() => run(false)} className="btn btn-sm btn-ghost text-err">Non versé</button>
      {error && <span role="alert" className="w-full text-xs text-err">{error}</span>}
    </div>
  );
}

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
