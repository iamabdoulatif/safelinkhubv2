"use client";

// TEMPORAIRE — modal de demande d'accès à une fonctionnalité verrouillée
// (router_link / remote_access). S'affiche quand un utilisateur non autorisé
// tente d'utiliser la fonctionnalité. Sans paiement : l'utilisateur envoie une
// simple demande (message facultatif) → l'admin est notifié (email + WhatsApp)
// et approuve depuis /admin/authorizations.
// TODO: Remplacer par système de paiement intégré.

import { useState, useTransition } from "react";
import { Lock, Loader2, CheckCircle2, ExternalLink } from "lucide-react";
import {
  type FeatureAccessId,
  featureAccessLabel,
  featureAccessDescription,
} from "@/lib/billing/feature-access-config";
import { requestFeatureAccess } from "@/lib/billing/feature-access-actions";
import { useTr } from "@/lib/i18n/phrases/client";
import { useDismiss } from "@/components/ui/useDismiss";

export default function FeatureAccessRequestModal({
  open,
  onClose,
  feature,
  latestStatus,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  feature: FeatureAccessId;
  latestStatus?: string | null;
  onSubmitted?: () => void;
}) {
  const tr = useTr();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ whatsappUrl: string; emailSent: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  useDismiss(open, onClose);
  if (!open) return null;

  const label = featureAccessLabel(feature);

  function submit() {
    setError(null);
    const fd = new FormData();
    fd.set("feature", feature);
    if (note.trim()) fd.set("note", note.trim());
    startTransition(async () => {
      const res = await requestFeatureAccess(fd);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setDone({ whatsappUrl: res.whatsappUrl, emailSent: res.emailSent });
      onSubmitted?.();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-paper p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-brand-deep" />
          <h2 className="text-lg font-bold text-ink">{tr("{0} — accès à débloquer", [tr(label)])}</h2>
        </div>

        {done ? (
          <div className="mt-4">
            <div className="flex items-start gap-2 rounded-lg bg-ok-soft p-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" />
              <div className="text-sm text-ok">
                <p className="font-medium">{tr("Demande envoyée !")}</p>
                <p className="mt-1">
                  {tr("Elle est en attente de validation par l'administrateur.")}
                  {done.emailSent ? tr(" Un email lui a été envoyé.") : ""}
                  {tr(" Vous pouvez aussi le prévenir directement via WhatsApp.")}
                </p>
                <a
                  href={done.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-deep px-3 py-1.5 text-xs font-medium text-white"
                >
                  {tr("Prévenir via WhatsApp")} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={onClose}
                className="btn btn-md btn-outline"
              >
                {tr("Fermer")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink-soft">{tr(featureAccessDescription(feature))}</p>

            {latestStatus === "pending" && (
              <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                {tr("Une demande est déjà ")}<strong>{tr("en attente de validation")}</strong>
                {tr(". Vous pouvez en renvoyer une si besoin.")}
              </p>
            )}
            {latestStatus === "rejected" && (
              <p className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
                {tr("Votre dernière demande a été ")}<strong>{tr("refusée")}</strong>
                {tr(". Vous pouvez en renvoyer une.")}
              </p>
            )}

            <div className="mt-4">
              <label className="block">
                <span className="text-xs font-medium text-ink-soft">
                  {tr("Message à l'administrateur (facultatif)")}
                </span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder={tr("Ex : je souhaite configurer mon MikroTik pour mon hotspot.")}
                  className="mt-1 w-full rounded-lg border border-line-soft px-3 py-2 text-sm"
                />
              </label>
            </div>

            {error && (
              <p className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">{tr(error)}</p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={onClose}
                className="btn btn-md btn-outline"
              >
                {tr("Annuler")}
              </button>
              <button
                onClick={submit}
                disabled={pending}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-deep px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60"
              >
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tr("Envoyer la demande d'accès")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
