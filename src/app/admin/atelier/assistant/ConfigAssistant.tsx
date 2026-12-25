"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Banknote, Building2, CircleAlert, CircleCheck, CircleX, KeyRound, Network, RefreshCw, Router as RouterIcon, Split, Wifi, type LucideIcon } from "lucide-react";
import Button, { buttonClass } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Filters";
import { checkConfig, compareConfig, isHotspot, isReadyType, plainError, vpnCost, type AssistantRouter, type Check, type ConfigType, type Facts, type Forms } from "@/lib/atelier/assistant";
import { REMOTE_ACCESS_SERVICES, remoteAccessPriceFcfa } from "@/lib/billing/remote-access-gate-config";
import { matches } from "@/lib/atelier/modules";
import { auditRouterConfig, type ConfigAuditItem } from "@/lib/mikrotik/config-audit";
import { detectRouterModel } from "@/lib/mikrotik/device-detect";
import { dualWanEngineReady } from "@/lib/mikrotik/dualwan-actions";
import { DUALWAN_DEFAULTS } from "@/lib/mikrotik/dualwan-defaults";
import BackupStep, { isFresh } from "./BackupStep";
import ResultStep from "./ResultStep";
import SettingsStep, { HOTSPOT_PARTS, type Template } from "./SettingsStep";
import { StepRail, StepTitle, STEPS } from "./StepFrame";
import { useDualWan } from "./useDualWan";
import ChoiceCards from "@/components/ui/ChoiceCards";
import { useTr } from "@/lib/i18n/phrases/client";
import type { Tr } from "@/lib/i18n/phrases/translate";

const TYPES: { type: ConfigType; icon: LucideIcon; title: string; text: string; changes: string }[] = [
  { type: "hotspot", icon: Wifi, title: "Hotspot simple", text: "Vos clients se connectent avec un ticket.", changes: "Réseau, WiFi, portail, MikHmon" },
  { type: "mobileMoney", icon: Banknote, title: "Hotspot avec Mobile Money", text: "Vos clients achètent leur forfait sur le portail.", changes: "Comme le hotspot simple, avec le paiement vérifié" },
  { type: "vpn", icon: KeyRound, title: "VPN et accès à distance", text: "Ouvrir Winbox, WebFig, SSH ou MikHmon de partout.", changes: "Une adresse publique par accès, rien d’autre" },
  { type: "multiwan", icon: Split, title: "Partage de charge", text: "Deux connexions internet se partagent les clients et se relaient en cas de panne.", changes: "Routes et répartition, hotspot conservé" },
  { type: "enterpriseWifi", icon: Building2, title: "WiFi entreprise", text: "Un identifiant par employé.", changes: "" },
  { type: "vlan", icon: Network, title: "VLAN et segmentation", text: "Séparer bureaux, invités et caméras.", changes: "" },
];

const DOT: Record<string, string> = { online: "bg-ok", offline: "bg-err" };
const STATUS: Record<string, string> = { online: "En ligne", offline: "Hors ligne", pending: "À installer", installing: "En installation" };

function initialForms(router: AssistantRouter | null): Forms {
  return {
    hotspot: {
      hotspotName: router?.saved?.hotspotName ?? "",
      ssid: router?.saved?.ssid ?? "",
      dnsName: router?.saved?.dnsName ?? "",
      gatewayIp: router?.bridge?.gatewayIp ?? "10.200.5.1",
      subnetBits: router?.bridge?.subnetBits ?? 19,
      ports: router?.bridge?.ports ?? [],
      portal: router?.saved?.portal ?? true,
      mikhmon: router?.saved?.mikhmon ?? true,
      added: [],
      templateId: router?.templateId ?? null,
      whatsapp: router?.contact.whatsapp ?? "",
      phone: router?.contact.phone ?? "",
    },
    vpn: { services: [], period: "monthly" },
    wan: { ...DUALWAN_DEFAULTS, mode: router?.bridge ? "complement" : "complet", lanInterface: router?.bridge?.name ?? "" },
  };
}

/** Brouillon de l'onglet : un appel ou un rechargement ne fait pas tout ressaisir. */
const DRAFT = "slh-assistant";
type Draft = { type: ConfigType; routerId: string; forms: Forms };
const readDraft = () => {
  try {
    return sessionStorage.getItem(DRAFT);
  } catch {
    return null;
  }
};

const EMPTY_FACTS: Omit<Facts, "gateways" | "backedUp"> = { hasWifi: null, supportsContainers: null, containerUnlocked: null, requiresUsb: false, hasUsb: false, engine: null };

export default function ConfigAssistant({ routers, templates, prices, country, gateways, initialType, initialRouter }: { routers: AssistantRouter[]; templates: Template[]; prices: { full: number; light: number } | null; country: string | null; gateways: boolean; initialType: ConfigType | null; initialRouter: string | null }) {
  const tr = useTr();
  const [type, setType] = useState<ConfigType | null>(initialType);
  const [routerId, setRouterId] = useState(initialRouter);
  const router = routers.find((r) => r.id === routerId) ?? null;
  const [step, setStep] = useState(initialType ? (router?.status === "online" ? 2 : 1) : 0);
  const [part, setPart] = useState(0);
  const [forms, setForms] = useState<Forms>(() => initialForms(router));
  // L'heure d'ouverture suffit à dire « moins d'un jour » ; une copie faite ici la dépasse.
  const [now] = useState(() => Date.now());
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const [skipBackup, setSkipBackup] = useState(false);
  const [facts, setFacts] = useState(EMPTY_FACTS);
  const [audit, setAudit] = useState<{ busy: boolean; items: ConfigAuditItem[]; error: string | null }>({ busy: false, items: [], error: null });
  const [accepted, setAccepted] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const moved = useRef(false);

  const saved = useSyncExternalStore(() => () => {}, readDraft, () => null);
  const draft = saved && step === 0 ? (JSON.parse(saved) as Draft) : null;
  const draftRouter = routers.find((r) => r.id === draft?.routerId);
  useEffect(() => {
    if (step === 0) return;
    try {
      if (step === 7) sessionStorage.removeItem(DRAFT);
      else if (step > 2 && type && routerId) sessionStorage.setItem(DRAFT, JSON.stringify({ type, routerId, forms } satisfies Draft));
    } catch {
      // Stockage refusé par le navigateur : l'assistant marche sans reprise.
    }
  }, [step, type, routerId, forms]);

  function resume(d: Draft) {
    setType(d.type);
    setRouterId(d.routerId);
    setForms(d.forms);
    go(2);
  }

  const backupAt = copiedAt ?? router?.backupAt ?? null;
  const backedUp = isFresh(backupAt, now);
  const allFacts: Facts = { ...facts, gateways, backedUp };
  const checks = type && router ? checkConfig(type, forms, router, allFacts) : [];
  // VPN et multi-WAN tiennent en un écran.
  const lastPart = type && isHotspot(type) ? HOTSPOT_PARTS.length - 1 : 0;
  const blocked = checks.some((c) => c.level === "block");

  useEffect(() => {
    if (!moved.current) return;
    frame.current?.querySelector<HTMLElement>("#etape-titre")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step, part]);

  function go(next: number) {
    moved.current = true;
    if (next === 3) setPart(next < step && step < 7 ? lastPart : 0);
    // Un réglage peut avoir changé : l'accord se redonne toujours.
    if (next < 7) setAccepted(false);
    setStep(next);
    if (next === 4) void inspect();
  }

  function pickRouter(r: AssistantRouter) {
    if (r.id === routerId) return;
    setRouterId(r.id);
    setForms(initialForms(r));
    setPart(0);
    setCopiedAt(null);
    setSkipBackup(false);
    setFacts(EMPTY_FACTS);
  }

  /** Lectures seules : modèle, état actuel, moteur. */
  async function inspect() {
    if (!router || !type) return;
    setForms((f) => ({ ...f, hotspot: { ...f.hotspot, formatUsb: false } }));
    setAudit({ busy: true, items: [], error: null });
    const [device, state, engine] = await Promise.all([
      isHotspot(type) ? detectRouterModel(router.id).catch(() => null) : null,
      auditRouterConfig(router.id).catch(() => null),
      type === "multiwan" ? dualWanEngineReady().catch(() => ({ ready: false, reason: "moteur injoignable" })) : null,
    ]);
    const d = device?.detected;
    setFacts({
      hasWifi: d?.hasWifi ?? null,
      supportsContainers: d?.supportsContainers ?? null,
      containerUnlocked: d?.supportsContainers ? d.containerFeatureEnabled : null,
      requiresUsb: d?.requiresUsbForContainer ?? false,
      hasUsb: d?.hasUsbStorage ?? false,
      usbToErase: d?.usbToErase ?? null,
      engine,
    });
    setAudit({ busy: false, items: state?.items ?? [], error: state?.error ? plainError(state.error) : state ? null : tr("Le routeur n’a pas répondu à la vérification.") });
  }

  const unread = Boolean(audit.error);
  const next: { label: string; ok: boolean; why?: string } = [
    { label: tr("Choisir le routeur"), ok: isReadyType(type), why: tr("Choisissez un besoin.") },
    { label: tr("Continuer"), ok: router?.status === "online", why: router ? tr("Ce routeur ne répond pas.") : tr("Choisissez un routeur.") },
    { label: tr("Passer aux réglages"), ok: backedUp || skipBackup, why: tr("Faites une copie, ou cochez la case.") },
    { label: part < lastPart ? tr(HOTSPOT_PARTS[part + 1]) : tr("Vérifier"), ok: true },
    { label: tr("Comparer"), ok: !audit.busy && !blocked && !unread, why: audit.busy ? tr("Lecture du routeur…") : unread ? tr("Le routeur doit répondre pour continuer.") : tr("Réglez d’abord les points en rouge.") },
    { label: tr("J’ai comparé, continuer"), ok: true },
    { label: router ? tr("Appliquer sur {0}", [router.name]) : tr("Appliquer"), ok: accepted, why: tr("Donnez votre accord pour appliquer.") },
    { label: "", ok: false },
  ][step];

  return (
    <div className="mx-auto max-w-6xl animate-fade-in-up">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{tr("Assistant de configuration")}</h1>
          {router && step > 1 && type && (
            <p className="mt-1 text-sm text-ink-soft">{tr(TYPES.find((t) => t.type === type)?.title)}{tr(" sur ")}<span className="font-medium text-ink">{router.name}</span></p>
          )}
        </div>
        {step < 7 && <Link href="/admin/atelier" className={`${buttonClass({ variant: "ghost", size: "sm" })} max-sm:-ml-3.5`}>{tr("Quitter")}</Link>}
      </header>

      <div className="grid gap-6 lg:grid-cols-[13rem_1fr] lg:gap-10">
        <StepRail step={step} locked={step === 7} onGo={go} />
        <section ref={frame} aria-labelledby="etape-titre" className="min-w-0 rounded-2xl border border-line bg-paper p-5 md:p-8">
          {draft && draftRouter && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-clay px-4 py-3">
              <p className="min-w-0 text-sm text-ink">{tr("Une configuration est restée en cours sur ")}<span className="font-semibold">{draftRouter.name}</span>{tr(". Rien n’a été appliqué.")}</p>
              <Button variant="outline" size="sm" onClick={() => resume(draft)}>{tr("Reprendre")}</Button>
            </div>
          )}
          {step === 0 && <TypeStep type={type} prices={prices} onPick={setType} />}
          {step === 1 && <RouterStep routers={routers} selected={routerId} onPick={pickRouter} />}
          {step === 2 && router && (
            <BackupStep router={router} now={now} backupAt={backupAt} skipped={skipBackup} onDone={setCopiedAt} onSkip={setSkipBackup} />
          )}
          {step === 3 && router && type && <SettingsStep type={type} forms={forms} router={router} templates={templates} part={part} onPart={setPart} onChange={setForms} />}
          {step === 4 && router && type && <CheckStep type={type} forms={forms} router={router} checks={checks} audit={audit} onRetry={inspect} onFormatUsb={(formatUsb) => setForms({ ...forms, hotspot: { ...forms.hotspot, formatUsb } })} onWithoutMikhmon={() => setForms({ ...forms, hotspot: { ...forms.hotspot, mikhmon: false } })} />}
          {step === 5 && router && type && <CompareStep type={type} forms={forms} router={router} country={country} />}
          {step === 6 && router && type && (
            <ConfirmStep type={type} forms={forms} router={router} checks={checks} accepted={accepted} onAccept={setAccepted} />
          )}
          {step === 7 && router && type && <ResultStep type={type} forms={forms} router={router} facts={allFacts} onEdit={() => go(3)} />}

          {step < 7 && (
            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              {step > 0 ? (
                <Button variant="ghost" className="max-sm:-ml-4 max-sm:self-start" onClick={() => (step === 3 && part > 0 ? setPart(part - 1) : go(step - 1))}>
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                  {tr(step === 3 && part > 0 ? HOTSPOT_PARTS[part - 1] : STEPS[step - 1])}
                </Button>
              ) : <span />}
              <div className="flex flex-wrap items-center justify-end gap-3 max-sm:w-full">
                {!next.ok && next.why && <span id="etape-raison" className="text-sm text-ink-soft">{tr(next.why)}</span>}
                <Button disabled={!next.ok} aria-describedby={!next.ok ? "etape-raison" : undefined} onClick={() => (step === 3 && part < lastPart ? (moved.current = true, setPart(part + 1)) : go(step + 1))} className="max-sm:w-full">
                  {tr(next.label)}
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          )}
        </section>
      </div>
    </div>
  );
}

const xof = (tr: Tr, n: number) => `${n.toLocaleString(tr.locale)} XOF`;
/** Le prix se dit avant de commencer, pas à la dernière étape. */
function priceOf(tr: Tr, type: ConfigType, prices: { full: number; light: number } | null) {
  if (type === "vpn") return tr("Dès {0} par mois et par accès", [xof(tr, Math.min(...REMOTE_ACCESS_SERVICES.map((s) => remoteAccessPriceFcfa(s.id, "monthly"))))]);
  if (type === "multiwan") return tr("Deux arrivées internet demandées");
  if (!prices) return tr("Prix affiché avant le paiement");
  return prices.full === prices.light ? tr("{0} par routeur", [xof(tr, prices.full)]) : tr("{0} par routeur, {1} avec MikHmon", [xof(tr, prices.light), xof(tr, prices.full)]);
}

function TypeStep({ type, prices, onPick }: { type: ConfigType | null; prices: { full: number; light: number } | null; onPick: (t: ConfigType) => void }) {
  const tr = useTr();
  return (
    <>
      <StepTitle title={tr("Que voulez-vous mettre en place ?")}>{tr("Chaque choix dit ce qu’il change sur le routeur et ce qu’il coûte.")}</StepTitle>
      <ChoiceCards
        name="type"
        aria-labelledby="etape-titre"
        className="md:grid-cols-2"
        value={type}
        onChange={onPick}
        options={TYPES.map(({ type: key, icon, title, text, changes }) => {
          const ready = isReadyType(key);
          return {
            value: key,
            icon,
            title: tr(title),
            text: (
              <>
                {tr(text)}
                <span className="mt-1 block text-[13px]">{ready ? <><span className="font-medium text-ink">{tr("Change :")}</span> {tr(changes)}</> : tr("À intégrer, pas encore utilisable")}</span>
              </>
            ),
            meta: ready && priceOf(tr, key, prices),
            disabled: !ready,
          };
        })}
      />
    </>
  );
}

function RouterStep({ routers, selected, onPick }: { routers: AssistantRouter[]; selected: string | null; onPick: (r: AssistantRouter) => void }) {
  const tr = useTr();
  const [query, setQuery] = useState("");
  if (!routers.length) {
    return (
      <>
        <StepTitle title={tr("Aucun routeur lié")}>{tr("L’assistant travaille sur un MikroTik déjà relié à SafeLinkHub.")}</StepTitle>
        <Link href="/admin/settings/router-setup?new=1" className={buttonClass()}>{tr("Lier un MikroTik")}</Link>
      </>
    );
  }
  // Ceux qu'on peut configurer d'abord.
  const shown = routers.filter((r) => matches(query, r.name, r.model ?? "", r.site ?? "")).sort((a, b) => Number(b.status === "online") - Number(a.status === "online"));
  return (
    <>
      <StepTitle title={tr("Sur quel routeur ?")}>{tr("Seul un routeur en ligne peut recevoir une configuration.")}</StepTitle>
      {routers.length > 6 && <SearchField label={tr("Chercher un routeur")} placeholder={tr("Nom, modèle ou site")} value={query} onChange={setQuery} className="mb-4 max-w-sm" />}
      <div role="radiogroup" aria-labelledby="etape-titre" className="max-h-[28rem] divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {shown.map((r) => {
          const online = r.status === "online";
          return (
            <label key={r.id} className={`flex min-h-16 items-center gap-3 px-4 py-3 text-sm has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-brand-deep ${r.id === selected ? "bg-clay" : ""} ${online ? "cursor-pointer hover:bg-clay" : ""}`}>
              <input type="radio" name="router" className="h-4 w-4 accent-[var(--ink)]" disabled={!online} checked={r.id === selected} onChange={() => onPick(r)} />
              <RouterIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-soft max-sm:hidden" />
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-medium ${online ? "text-ink" : "text-ink-soft"}`}>{r.name}</span>
                <span className="block truncate text-ink-soft">{[r.model ?? tr("Modèle inconnu"), r.site, r.bridge ? tr("hotspot en place") : tr("pas encore configuré")].filter(Boolean).join(", ")}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-ink-soft">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[r.status] ?? "bg-line-strong"}`} />
                {tr(STATUS[r.status] ?? "État inconnu")}
              </span>
            </label>
          );
        })}
        {shown.length === 0 && <p className="px-4 py-8 text-center text-sm text-ink-soft">{tr("Aucun routeur ne correspond.")}</p>}
      </div>
    </>
  );
}

const LEVEL: Record<Check["level"], { icon: LucideIcon; tone: string; title: string }> = {
  block: { icon: CircleX, tone: "text-err", title: "À corriger avant de continuer" },
  risk: { icon: CircleAlert, tone: "text-warn", title: "À savoir" },
  ok: { icon: CircleCheck, tone: "text-ok", title: "En ordre" },
};

function Checks({ checks, levels }: { checks: Check[]; levels: Check["level"][] }) {
  const tr = useTr();
  return (
    <div className="space-y-6">
      {levels.map((level) => {
        const { icon: Icon, tone, title } = LEVEL[level];
        const items = checks.filter((c) => c.level === level);
        return items.length ? (
          <div key={level}>
            <h3 className="text-sm font-semibold text-ink">{tr(title)}</h3>
            <ul className="mt-2 space-y-2">
              {items.map((c) => (
                <li key={c.text} className="flex gap-2.5 text-sm text-ink">
                  <Icon aria-hidden="true" className={`mt-px h-5 w-5 shrink-0 ${tone}`} />
                  {tr(c.text)}
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
    </div>
  );
}

const AUDIT_WORD = { ok: "En place", missing: "Absent", incomplete: "Incomplet" } as const;

function CheckStep({ type, forms, router, checks, audit, onRetry, onWithoutMikhmon, onFormatUsb }: { type: ConfigType; forms: Forms; router: AssistantRouter; checks: Check[]; audit: { busy: boolean; items: ConfigAuditItem[]; error: string | null }; onRetry: () => void; onWithoutMikhmon: () => void; onFormatUsb: (oui: boolean) => void }) {
  const tr = useTr();
  const { run, start } = useDualWan(router.id);
  return (
    <>
      <StepTitle title={tr("Vérification avant d’appliquer")}>{tr("Lecture seule : le routeur est interrogé, rien n’est modifié.")}</StepTitle>
      <div aria-live="polite">
        {audit.busy ? (
          <div role="status">
            <p className="text-sm text-ink">{tr("Lecture de ")}{router.name}…</p>
            <div aria-hidden="true" className="mt-4 space-y-3">{[0, 1, 2, 3].map((i) => <span key={i} className="squelette block h-5 rounded" />)}</div>
          </div>
        ) : (
          <>
            {audit.error && (
              <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl bg-err-soft p-4 text-sm text-err">
                <span className="min-w-0 flex-1 basis-60">{tr(audit.error)}</span>
                <Button size="sm" variant="outline" onClick={onRetry}><RefreshCw aria-hidden="true" className="h-4 w-4" />{tr("Relire le routeur")}</Button>
              </div>
            )}
            {checks.some((c) => c.fix === "mikhmon") && (
              <div className="mb-6 flex flex-wrap items-center gap-2.5 rounded-xl bg-clay p-4 text-sm">
                <p className="min-w-0 flex-1 basis-60 text-ink">{tr("MikHmon peut attendre : votre hotspot fonctionne sans lui.")}</p>
                <Button size="sm" onClick={onWithoutMikhmon}>{tr("Continuer sans MikHmon")}</Button>
                <Link href={`/admin/settings/router-setup?router=${router.id}&etape=3`} className={buttonClass({ variant: "outline", size: "sm" })}>{tr("Déverrouiller les conteneurs")}</Link>
              </div>
            )}
            {checks.some((c) => c.fix === "usb") && (
              <div className="mb-6 rounded-xl bg-clay p-4 text-sm text-ink">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
                  <input type="checkbox" checked={forms.hotspot.formatUsb === true} onChange={(e) => onFormatUsb(e.target.checked)} className="h-4 w-4 shrink-0" />
                  {tr("J’accepte que tout le contenu de la clé USB soit effacé.")}
                </label>
                <p className="mt-1 text-ink-soft">{tr("Pour garder ses fichiers, retirez-la du routeur puis relisez-le.")}</p>
                <div className="mt-3 flex flex-wrap gap-2.5">
                  <Button size="sm" variant="outline" onClick={onRetry}><RefreshCw aria-hidden="true" className="h-4 w-4" />{tr("Relire le routeur")}</Button>
                  <Button size="sm" variant="outline" onClick={onWithoutMikhmon}>{tr("Continuer sans MikHmon")}</Button>
                </div>
              </div>
            )}
            <Checks checks={checks} levels={["block", "risk", "ok"]} />
            {audit.items.length > 0 && (
              <div className="mt-7">
                <h3 className="text-sm font-semibold text-ink">{tr("État actuel du routeur")}</h3>
                <ul className="mt-2 divide-y divide-line border-y border-line">
                  {audit.items.map((item) => (
                    <li key={item.key} className="flex justify-between gap-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{tr(item.label)}</span>
                        {item.detail && <span className="mt-0.5 block text-[13px] text-ink-soft">{tr(item.detail)}</span>}
                      </span>
                      <span className={`shrink-0 ${item.status === "ok" ? "text-ok" : "text-ink-soft"}`}>{item.status === "ok" && item.detail ? tr("En ordre") : tr(AUDIT_WORD[item.status])}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {type === "multiwan" && !checks.some((c) => c.level === "block") && (
              <div className="mt-7 rounded-xl bg-clay p-4 text-sm">
                <p className="font-semibold text-ink">{tr("Voir les commandes sans les appliquer")}</p>
                <p className="mt-1 text-ink-soft">{tr("Le moteur prépare son plan sur ce routeur et vous le montre.")}</p>
                <Button size="sm" variant="outline" className="mt-3" disabled={run?.busy} aria-busy={run?.busy} onClick={() => start({ ...forms.wan, dryRun: true })}>{run?.busy ? tr("Simulation en cours") : tr("Simuler")}</Button>
                {run?.error && <p role="alert" className="mt-3 text-err">{tr(run.error)}</p>}
                {run?.ok && <pre tabIndex={0} className="mt-3 max-h-60 overflow-auto rounded-lg bg-paper p-3 text-xs text-ink">{run.commands.join("\n") || tr("Tout est déjà en place.")}</pre>}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function CompareStep({ type, forms, router, country }: { type: ConfigType; forms: Forms; router: AssistantRouter; country: string | null }) {
  const tr = useTr();
  const rows = compareConfig(type, forms, router);
  const changed = rows.filter((r) => r.changed).length;
  return (
    <>
      <StepTitle title={changed ? tr("{0} réglage{1} à poser ou à changer", [changed, changed > 1 ? "s" : ""]) : tr("Aucun réglage ne change")}>
        {tr("« Non enregistré » : SafeLinkHub n’a pas la valeur actuelle de ce réglage, il sera posé.")}
      </StepTitle>
      <div role="table" aria-label={tr("Configuration actuelle et configuration prévue")} className="text-sm">
        <div role="row" className="hidden grid-cols-[1fr_1fr_1fr] gap-4 border-b border-line pb-2 text-ink-soft sm:grid">
          <span role="columnheader">{tr("Réglage")}</span>
          <span role="columnheader">{tr("Aujourd’hui")}</span>
          <span role="columnheader">{tr("Après")}</span>
        </div>
        {rows.map((r) => (
          <div role="row" key={r.label} className="grid gap-x-4 gap-y-1 border-b border-line py-3 sm:grid-cols-[1fr_1fr_1fr]">
            <span role="rowheader" className="font-medium text-ink">{tr(r.label)}</span>
            <span role="cell" className="break-words text-ink-soft"><span className="sm:hidden">{tr("Aujourd’hui : ")}</span>{tr(r.now)}</span>
            <span role="cell" className="flex items-start gap-1.5 break-words text-ink">
              <span className="sm:hidden text-ink-soft">{tr("Après :")}</span>
              <span className={r.changed ? "rounded bg-brand/40 px-1.5 font-semibold" : ""}>{tr(r.next)}</span>
              {!r.changed && <span className="text-ink-soft">{tr("(inchangé)")}</span>}
            </span>
          </div>
        ))}
      </div>
      {isHotspot(type) && <p className="mt-5 text-sm text-ink-soft">{tr("Vos tickets et vos utilisateurs déjà créés sont conservés. ")}{country ? tr("Les ondes WiFi suivent le pays de votre compte ({0}). ", [country]) : ""}{tr("L’heure du routeur est réglée sur GMT, celle d’Abidjan.")}</p>}
    </>
  );
}

function ConfirmStep({ type, forms, router, checks, accepted, onAccept }: { type: ConfigType; forms: Forms; router: AssistantRouter; checks: Check[]; accepted: boolean; onAccept: (v: boolean) => void }) {
  const tr = useTr();
  const cost = type === "vpn" ? vpnCost(forms.vpn, router) : 0;
  return (
    <>
      <StepTitle title={tr("Appliquer sur {0} ?", [router.name])}>{tr("C’est la seule étape qui modifie le routeur.")}</StepTitle>
      <Checks checks={checks} levels={["risk"]} />
      {type === "vpn" ? (
        <p className="mt-6 text-sm text-ink">
          {tr("Prix maximum : ")}<strong className="tabular-nums">{cost.toLocaleString(tr.locale)} XOF</strong>{tr(", pris sur votre solde si l’accès n’est ni offert ni déjà réglé.")}
        </p>
      ) : isHotspot(type) ? (
        <p className="mt-6 text-sm text-ink">{tr("Si l’installation n’est pas encore réglée pour ce routeur, le paiement vous est demandé après la préparation du réseau.")}</p>
      ) : null}
      <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-ink p-4 text-sm">
        <input type="checkbox" checked={accepted} onChange={(e) => onAccept(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]" />
        <span className="font-medium text-ink">{tr("J’ai lu les changements et les risques. J’autorise SafeLinkHub à modifier ")}{router.name}{tr(" maintenant.")}</span>
      </label>
    </>
  );
}
