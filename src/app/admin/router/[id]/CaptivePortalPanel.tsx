"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, LayoutTemplate, UploadCloud } from "lucide-react";
import { installRouterPortal, listRouterPortalTemplates } from "@/lib/captive-templates/actions";
import { useTr } from "@/lib/i18n/phrases/client";

type Templates = Extract<Awaited<ReturnType<typeof listRouterPortalTemplates>>, { success: true }>;

/**
 * Portail captif DEPUIS LA PAGE DU ROUTEUR.
 *
 * La page « Portails captifs » n'installe que sur les routeurs de l'org de la
 * session ; un superadmin qui dépanne un routeur client — HSPT-SATA servait le
 * portail RouterOS d'usine — n'avait aucun chemin. Ici, les modèles listés et
 * l'installateur sont ceux de l'organisation DU ROUTEUR : l'admin de l'org y
 * accède sur ses routeurs, le superadmin sur tous. Même installateur, mêmes
 * garanties (forfaits importés, walled-garden, modèle mémorisé).
 */
export default function CaptivePortalPanel({ routerId }: { routerId: string }) {
  const tr = useTr();
  const [data, setData] = useState<Templates | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let vivant = true;
    listRouterPortalTemplates(routerId).then((res) => {
      if (!vivant) return;
      if ("error" in res) return setLoadError(res.error);
      setData(res);
      setTemplateId(res.current?.id ?? res.templates.find((t) => t.isDefault)?.id ?? res.templates[0]?.id ?? "");
    });
    return () => {
      vivant = false;
    };
  }, [routerId]);

  function install() {
    if (!templateId || pending) return;
    setFeedback(null);
    start(async () => {
      const res = await installRouterPortal(routerId, templateId);
      if (!res || ("error" in res && res.error)) {
        setFeedback({ ok: false, text: (res && "error" in res && res.error) || tr("Échec de l'installation.") });
        return;
      }
      if ("success" in res && res.success) {
        const partiel = "partial" in res && res.partial;
        const motif = res.failed?.[0]?.error;
        setFeedback({
          ok: !partiel,
          text:
            tr("Portail installé sur le hotspot « {0} » ({1} fichiers, SSID {2}).", [res.server, res.uploaded, res.ssid]) +
            ("plansAdopted" in res && res.plansAdopted ? tr(" {0} forfait(s) repris du routeur.", [res.plansAdopted]) : "") +
            (partiel ? tr(" Mais {0} fichier(s) ont échoué{1} — réessayez.", [res.failed?.length ?? 0, motif ? ` (${motif})` : ""]) : ""),
        });
        const installed = data?.templates.find((t) => t.id === templateId) ?? null;
        if (data && installed) setData({ ...data, current: installed });
      }
    });
  }

  return (
    <section className="mb-6 border border-line bg-paper p-5 rounded-xl">
      <div className="flex items-center gap-2">
        <LayoutTemplate className="h-4.5 w-4.5 text-ink" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-ink">{tr("Portail captif")}</h2>
      </div>
      <p className="mt-1.5 text-sm leading-6 text-ink-soft">
        {tr("La page que les clients voient en se connectant au Wi-Fi. Modèles de l'organisation de ce routeur ; l'installation détecte le serveur hotspot actif, pousse les fichiers, reprend les forfaits et pose le walled-garden de paiement.")}
      </p>

      {loadError && <p className="mt-3 text-sm text-err">{tr(loadError)}</p>}

      {data && (
        <>
          <p className="mt-3 text-sm text-ink">
            {tr("Actuellement :")}{" "}
            {data.current ? (
              <span className="font-bold">{data.current.name}</span>
            ) : (
              <span className="font-bold text-warn">{tr("aucun modèle SafeLinkHub mémorisé — probablement le portail RouterOS d'usine")}</span>
            )}
          </p>

          {data.templates.length === 0 ? (
            <p className="mt-3 text-sm text-ink-soft">
              {tr("Cette organisation n'a aucun portail multi-fichiers. Créez-en un dans Réglages → Portail captif (galerie de thèmes, ou import).")}
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                disabled={pending}
                className="min-w-64 rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink disabled:opacity-60"
              >
                {data.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.isDefault ? tr(" (par défaut)") : ""}
                    {data.current?.id === t.id ? tr(" — installé") : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={pending || !templateId}
                onClick={install}
                className="btn btn-md btn-primary inline-flex items-center gap-2"
              >
                {pending ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <UploadCloud aria-hidden="true" className="h-4 w-4" />
                )}
                {data.current?.id === templateId ? tr("Réinstaller le portail") : tr("Installer le portail")}
              </button>
            </div>
          )}

          {feedback && (
            <p role="status" className={`mt-3 text-sm ${feedback.ok ? "text-ok" : "text-err"}`}>
              {tr(feedback.text)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
