"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { basculerNouraPortail } from "@/lib/captive-templates/actions";
import { NOURA } from "@/components/support/support-chat-ui";

/** Noura visible, ou non, par les clients de CE routeur. */
export default function NouraPortailReglage({ routerId, actif: initial }: { routerId: string; actif: boolean }) {
  const [actif, setActif] = useState(initial);
  const [message, setMessage] = useState<{ erreur: boolean; texte: string } | null>(null);
  const [enCours, lancer] = useTransition();

  const basculer = () =>
    lancer(async () => {
      setMessage(null);
      const r = await basculerNouraPortail(routerId, !actif).catch(() => ({ error: "Connexion perdue. Réessayez." }));
      if ("error" in r) return setMessage({ erreur: true, texte: r.error });
      setActif(r.actif);
      setMessage({ erreur: false, texte: r.summary });
    });

  return (
    <section className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line p-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà optimisée */}
      <img src={NOURA} alt="" className="h-12 w-12 rounded-full object-cover" />
      <div className="min-w-0 flex-1 basis-56">
        <h3 className="text-sm font-semibold text-ink">Noura sur ce portail</h3>
        <p className="mt-0.5 text-xs text-ink-soft">
          À l&apos;écrit ou à la voix, vos clients retrouvent un ticket perdu, débloquent un ticket attaché à un ancien téléphone et savent s&apos;il est encore valable. Internet reste fermé sans code.
        </p>
      </div>
      <button type="button" onClick={basculer} disabled={enCours} className={`btn btn-md ${actif ? "btn-outline" : "btn-primary"} inline-flex items-center gap-2`}>
        {enCours && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
        {enCours ? (actif ? "Désactivation…" : "Pose sur le portail…") : actif ? "Désactiver" : "Activer"}
      </button>
      {message && (
        <p role="status" className={`w-full rounded-lg px-3 py-2 text-sm ${message.erreur ? "bg-err-soft text-err" : "bg-ok-soft text-ok"}`}>{message.texte}</p>
      )}
    </section>
  );
}
