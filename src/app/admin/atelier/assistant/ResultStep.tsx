"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Clock, Loader2, type LucideIcon } from "lucide-react";
import Button, { buttonClass } from "@/components/ui/Button";
import { installSnapshot, offerOf, plainError, type AssistantRouter, type ConfigType, type Facts, type Forms } from "@/lib/atelier/assistant";
import { getAutoSetupGateStatus } from "@/lib/billing/auto-setup-authorization-actions";
import type { AutoSetupOffer } from "@/lib/billing/auto-setup-gate-config";
import { serviceLabel } from "@/lib/billing/remote-access-gate-config";
import { saveBridge } from "@/lib/mikrotik/bridges";
import { HOTSPOT_BRIDGE_NAME } from "@/lib/mikrotik/constants";
import { enablePortForward } from "@/lib/mikrotik/port-forward";
import AutoSetupInstallStep from "../../settings/router-setup/AutoSetupInstallStep";
import AutoSetupPaywallModal from "../../settings/router-setup/AutoSetupPaywallModal";
import { markConfirmed } from "../../settings/router-setup/setup-draft";
import { StepTitle } from "./StepFrame";
import { useDualWan } from "./useDualWan";
import { useTr } from "@/lib/i18n/phrases/client";

type OpState = "wait" | "busy" | "ok" | "pay" | "fail";
type Op = { label: string; state: OpState; note?: string };
const LOOK: Record<OpState, { icon: LucideIcon; tone: string; word: string }> = {
  wait: { icon: Clock, tone: "text-ink-soft", word: "En attente" },
  busy: { icon: Loader2, tone: "text-ink", word: "En cours" },
  ok: { icon: CircleCheck, tone: "text-ok", word: "Fait" },
  pay: { icon: Clock, tone: "text-warn", word: "À régler" },
  fail: { icon: CircleX, tone: "text-err", word: "Échec" },
};

/** Chronologie des opérations réellement lancées. */
function Timeline({ ops }: { ops: Op[] }) {
  const tr = useTr();
  return (
    <ol aria-live="polite" className="divide-y divide-line border-y border-line">
      {ops.map((op) => {
        const { icon: Icon, tone, word } = LOOK[op.state];
        return (
          <li key={op.label} className="flex items-start gap-3 py-3.5 text-sm">
            <Icon aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${tone} ${op.state === "busy" ? "animate-spin" : ""}`} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink">{tr(op.label)}</span>
              {op.note && <span className="mt-0.5 block break-words text-ink-soft">{tr(op.note)}</span>}
            </span>
            <span className={`shrink-0 font-semibold ${tone}`}>{tr(word)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function After({ router, failed, onEdit }: { router: AssistantRouter; failed: boolean; onEdit: () => void }) {
  const tr = useTr();
  return (
    <div className="mt-8">
      <h3 className="font-semibold text-ink">{tr("Et maintenant")}</h3>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Link href={`/admin/router/${router.id}`} className={buttonClass({ variant: failed ? "outline" : "primary" })}>{tr("Voir la fiche du routeur")}</Link>
        {failed && <Button variant="outline" onClick={onEdit}>{tr("Corriger les réglages")}</Button>}
        <Link href="/admin/router/backups" className={buttonClass({ variant: "outline" })}>{tr("Restaurer une copie")}</Link>
      </div>
    </div>
  );
}

export default function ResultStep({ type, forms, router, facts, onEdit }: { type: ConfigType; forms: Forms; router: AssistantRouter; facts: Facts; onEdit: () => void }) {
  if (type === "vpn") return <VpnResult forms={forms} router={router} onEdit={onEdit} />;
  if (type === "multiwan") return <WanResult forms={forms} router={router} onEdit={onEdit} />;
  return <HotspotResult offer={offerOf(type)} forms={forms} router={router} facts={facts} onEdit={onEdit} />;
}

/** Lance une seule fois, même quand React monte l'écran deux fois. */
function useOnce(task: () => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    task();
    // L'accord vient d'être donné : une seule exécution, avec ces réglages-là.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function VpnResult({ forms, router, onEdit }: { forms: Forms; router: AssistantRouter; onEdit: () => void }) {
  const tr = useTr();
  const wanted = forms.vpn.services.filter((s) => !router.services.includes(s));
  const [ops, setOps] = useState<Op[]>(wanted.map((s) => ({ label: tr("Ouvrir {0}", [serviceLabel(s)]), state: "wait" })));
  useOnce(async () => {
    const put = (i: number, patch: Partial<Op>) => setOps((prev) => prev.map((op, j) => (j === i ? { ...op, ...patch } : op)));
    // Un par un : le relais et le portefeuille ne se partagent pas.
    for (const [i, service] of wanted.entries()) {
      put(i, { state: "busy" });
      const res = await enablePortForward(router.id, service, forms.vpn.period).catch(() => ({ error: "Could not connect" }));
      if ("needsAuthorization" in res && res.needsAuthorization) put(i, { state: "pay", note: tr("Rien n’a été débité. Réglez cet accès depuis la page Accès distant : il s’ouvrira tout seul.") });
      else if (res.error) put(i, { state: "fail", note: plainError(res.error) });
      else put(i, { state: "ok", note: tr("L’adresse à utiliser est sur la page Accès distant.") });
    }
  });
  const busy = ops.some((o) => o.state === "wait" || o.state === "busy");
  return (
    <>
      <StepTitle title={busy ? tr("Ouverture des accès") : ops.every((o) => o.state === "ok") ? tr("Accès ouverts") : tr("Terminé, avec des points à régler")} />
      <Timeline ops={ops} />
      {!busy && (
        <>
          <p className="mt-5"><Link href={`/admin/remote-access/${router.id}`} className="inline-flex min-h-11 items-center font-semibold text-brand-deep underline">{tr("Ouvrir la page Accès distant de ce routeur")}</Link></p>
          <After router={router} failed={ops.some((o) => o.state === "fail")} onEdit={onEdit} />
        </>
      )}
    </>
  );
}

function WanResult({ forms, router, onEdit }: { forms: Forms; router: AssistantRouter; onEdit: () => void }) {
  const tr = useTr();
  const { run, start } = useDualWan(router.id);
  useOnce(() => void start({ ...forms.wan, dryRun: false }));
  const state: OpState = !run || run.busy ? "busy" : run.ok ? "ok" : "fail";
  return (
    <>
      <StepTitle title={state === "busy" ? tr("Application en cours") : state === "ok" ? tr("Répartition appliquée") : tr("L’application s’est arrêtée")} />
      <Timeline ops={[{ label: tr("Copier, appliquer et vérifier la répartition"), state, note: run?.error ?? (run?.ok ? tr("{0} commande{1} appliquée{2}.", [run.commands.length, run.commands.length > 1 ? "s" : "", run.commands.length > 1 ? "s" : ""]) : tr("Gardez cette page ouverte.")) }]} />
      {state !== "busy" && <After router={router} failed={state === "fail"} onEdit={onEdit} />}
    </>
  );
}

function HotspotResult({ offer, forms, router, facts, onEdit }: { offer: AutoSetupOffer; forms: Forms; router: AssistantRouter; facts: Facts; onEdit: () => void }) {
  const tr = useTr();
  const f = forms.hotspot;
  const [phase, setPhase] = useState<"network" | "pay" | "install" | "failed">("network");
  const [error, setError] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [latest, setLatest] = useState<string | null>(null);

  async function applyNetwork() {
    setError(null);
    setPhase("network");
    /* L'écran d'installation existant lit ces réglages ; il est aussi celui où
       revient un paiement. */
    const key = `slh:autosetup:${router.id}`;
    try {
      sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key) ?? "{}"), ...installSnapshot(f, router, facts.hasUsb, offer), jobId: undefined, confirmedAt: undefined }));
    } catch {
      setError(tr("Ce navigateur refuse d’enregistrer les réglages. Quittez la navigation privée, puis recommencez."));
      return setPhase("failed");
    }
    const data = new FormData();
    data.set("routerId", router.id);
    data.set("name", router.bridge?.name ?? HOTSPOT_BRIDGE_NAME);
    data.set("gatewayIp", f.gatewayIp.trim());
    data.set("subnetBits", String(f.subnetBits));
    data.set("hotspotEnabled", "on");
    data.set("preventSharing", "on");
    f.ports.forEach((p) => data.append("ports", p));
    const res = await saveBridge(undefined, data).catch(() => ({ error: "Could not connect" }));
    if (res?.error) {
      setError(plainError(res.error));
      return setPhase("failed");
    }
    const gate = await getAutoSetupGateStatus(router.id).catch(() => null);
    setLatest(gate?.latestStatus ?? null);
    const unpaid = gate && !gate.superadmin && !gate.authorized;
    if (!unpaid) markConfirmed(router.id);
    setPhase(unpaid ? "pay" : "install");
  }
  useOnce(() => void applyNetwork());

  if (phase === "install") {
    return (
      <AutoSetupInstallStep
        embedded
        onBack={onEdit}
        routerId={router.id}
        hotspotBridge={{ gatewayIp: f.gatewayIp.trim(), subnetBits: f.subnetBits }}
        savedHotspotNames={{ serverName: router.serverName }}
      />
    );
  }
  return (
    <>
      <StepTitle title={phase === "network" ? tr("Préparation du réseau") : phase === "pay" ? tr("Réseau prêt, installation à régler") : tr("Le réseau n’a pas pu être préparé")} />
      <Timeline
        ops={[
          { label: tr("Préparer le réseau des clients"), state: phase === "network" ? "busy" : phase === "failed" ? "fail" : "ok", note: error ?? undefined },
          { label: tr("Installer le hotspot"), state: phase === "pay" ? "pay" : "wait", note: phase === "failed" ? tr("Pas commencé.") : phase === "pay" ? tr("Elle démarre dès que le paiement est confirmé.") : undefined },
        ]}
      />
      {phase === "pay" && (
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button onClick={() => setPayOpen(true)}>{tr("Régler l’installation")}</Button>
          <Button variant="outline" onClick={() => setPhase("install")}>{tr("J’ai déjà réglé")}</Button>
        </div>
      )}
      {phase === "failed" && (
        <>
          <Button className="mt-5" onClick={() => void applyNetwork()}>{tr("Réessayer")}</Button>
          <After router={router} failed onEdit={onEdit} />
        </>
      )}
      <AutoSetupPaywallModal
        open={payOpen}
        onClose={() => {
          setPayOpen(false);
          // Demande envoyée ou solde débité : le serveur installe, on montre le suivi.
          if (submitted) setPhase("install");
        }}
        routerId={router.id}
        supportsContainers={f.mikhmon && facts.supportsContainers !== false}
        offer={offer}
        latestStatus={latest}
        onSubmitted={() => setSubmitted(true)}
      />
    </>
  );
}
