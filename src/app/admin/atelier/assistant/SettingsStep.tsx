"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus, RefreshCw, X } from "lucide-react";
import Button from "@/components/ui/Button";
import { Segments } from "@/components/ui/Filters";
import { addTariff, isWanPort, plainError, TARIFF_UNITS, tariffLabel, tariffsOf, type AssistantRouter, type ConfigType, type Forms, type HotspotForm } from "@/lib/atelier/assistant";
import { BILLING_PERIODS, REMOTE_ACCESS_SERVICES, remoteAccessPriceFcfa } from "@/lib/billing/remote-access-gate-config";
import type { BillingPeriod } from "@/lib/mikrotik/billing-plans";
import { listRouterInterfaces } from "@/lib/mikrotik/bridges";
import type { DurationUnit } from "@/lib/mikrotik/voucher-profiles";
import { STARLINK_PAIRS } from "@/lib/mikrotik/dualwan-defaults";
import { portalDomainSuggestions, ssidFromHotspotName } from "@/lib/net/portal-domain";
import { computeSubnetInfo } from "@/lib/net/subnet";
import { StepTitle } from "./StepFrame";

type Port = { name: string; type: string; running: boolean; disabled: boolean };
type PortState = { ports: Port[] | null; error: string | null };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-ink">{label}</span>
      <span className="mt-1.5 block">{children}</span>
      {hint && <span className="mt-1 block text-[13px] text-ink-soft">{hint}</span>}
    </label>
  );
}

function Toggle({ checked, onChange, title, text }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-3 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ink)]" />
      <span>
        <span className="block font-medium text-ink">{title}</span>
        <span className="block text-ink-soft">{text}</span>
      </span>
    </label>
  );
}

/** Les prises lues sur le routeur. Illisible : on le dit, on ne propose pas une liste inventée. */
function Ports({ state, value, saved, onChange, onRetry }: { state: PortState; value: string[]; saved: string[]; onChange: (v: string[]) => void; onRetry: () => void }) {
  const live = state.ports?.filter((p) => !p.disabled && p.type !== "veth") ?? null;
  const names = live?.map((p) => p.name) ?? (state.error ? saved : null);
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">Prises et WiFi pour vos clients</legend>
      {names === null ? (
        <div role="status" className="mt-2 flex flex-wrap gap-2">
          <span className="sr-only">Lecture des prises du routeur…</span>
          {[0, 1, 2, 3, 4].map((i) => <span key={i} aria-hidden="true" className="squelette h-11 w-24 rounded-lg" />)}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {names.map((name) => {
            const wan = isWanPort(name);
            const on = value.includes(name);
            const plugged = live?.find((p) => p.name === name)?.running;
            return (
              <label key={name} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm ${wan ? "border-dashed border-line-strong text-ink-soft" : on ? "cursor-pointer border-ink bg-ink text-paper" : "cursor-pointer border-line-strong text-ink hover:border-ink"} has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-deep`}>
                <input type="checkbox" className="sr-only" disabled={wan} checked={on && !wan} onChange={() => onChange(on ? value.filter((v) => v !== name) : [...value, name])} />
                {name}
                <span className="text-xs opacity-80">{wan ? "internet" : plugged ? "branché" : ""}</span>
              </label>
            );
          })}
        </div>
      )}
      {state.error && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-warn-soft p-3 text-sm text-warn">
          <span className="min-w-0 flex-1 basis-60">{plainError(state.error)} {saved.length > 0 ? "Les prises affichées sont celles du dernier enregistrement." : ""}</span>
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            Relire
          </Button>
        </div>
      )}
    </fieldset>
  );
}

const SIZES = [
  { bits: 24, label: "Petite zone, 253 appareils" },
  { bits: 22, label: "Zone moyenne, 1 000 appareils" },
  { bits: 19, label: "Grande zone, 8 000 appareils" },
];

function HotspotSettings({ type, form, router, onChange }: { type: ConfigType; form: HotspotForm; router: AssistantRouter; onChange: (f: HotspotForm) => void }) {
  const [state, setState] = useState<PortState>({ ports: null, error: null });
  const [read, setRead] = useState(0);
  useEffect(() => {
    let alive = true;
    listRouterInterfaces(router.id)
      .then((res) => alive && setState({ ports: res.ports ?? null, error: res.error ?? null }))
      .catch(() => alive && setState({ ports: null, error: "Could not connect" }));
    return () => {
      alive = false;
    };
  }, [router.id, read]);

  const set = (patch: Partial<HotspotForm>) => onChange({ ...form, ...patch });
  const sizes = SIZES.some((s) => s.bits === form.subnetBits) ? SIZES : [...SIZES, { bits: form.subnetBits, label: `Taille actuelle, /${form.subnetBits}` }];
  const net = computeSubnetInfo(form.gatewayIp.trim(), form.subnetBits);

  /** WiFi et adresse suivent le nom tant qu'on ne les a pas écrits soi-même. */
  function rename(name: string) {
    const follows = (value: string, derived: string) => !value.trim() || value === derived;
    set({
      hotspotName: name,
      ...(follows(form.ssid, ssidFromHotspotName(form.hotspotName)) && { ssid: ssidFromHotspotName(name) }),
      ...(follows(form.dnsName, portalDomainSuggestions(form.hotspotName)[0] ?? "") && { dnsName: portalDomainSuggestions(name)[0] ?? "" }),
    });
  }

  return (
    <div className="space-y-7">
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Nom du hotspot" hint="Visible dans vos rapports. Exemple : MIRADOR-WIFI.">
          <input className="field h-11" value={form.hotspotName} maxLength={40} onChange={(e) => rename(e.target.value)} required />
        </Field>
        <Field label="Nom du WiFi" hint="Ce que vos clients lisent sur leur téléphone.">
          <input className="field h-11" value={form.ssid} maxLength={32} onChange={(e) => set({ ssid: e.target.value })} />
        </Field>
        <Field label="Adresse du portail" hint="La page qui s’ouvre avant internet.">
          <input className="field h-11" value={form.dnsName} maxLength={60} onChange={(e) => set({ dnsName: e.target.value })} required autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Taille du réseau">
          <select className="field h-11" value={form.subnetBits} onChange={(e) => set({ subnetBits: Number(e.target.value) })}>
            {sizes.map((s) => <option key={s.bits} value={s.bits}>{s.label}</option>)}
          </select>
        </Field>
      </div>

      <Ports state={state} value={form.ports} saved={router.bridge?.ports ?? []} onChange={(ports) => set({ ports })} onRetry={() => { setState({ ports: null, error: null }); setRead((n) => n + 1); }} />

      <div className="divide-y divide-line border-y border-line">
        <Toggle checked={form.portal} onChange={(portal) => set({ portal })} title="Portail captif" text={type === "mobileMoney" ? "Obligatoire ici : c’est là que vos clients paient." : "La page où vos clients entrent leur ticket."} />
        <Toggle checked={form.mikhmon} onChange={(mikhmon) => set({ mikhmon })} title="MikHmon" text="Le gestionnaire de tickets, installé dans le routeur quand le modèle le permet." />
      </div>

      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium text-ink">Réglages avancés</summary>
        <div className="mt-2 grid gap-5 md:grid-cols-2">
          <Field label="Adresse du routeur sur ce réseau" hint={net ? `Vos clients recevront une adresse entre ${net.firstUsable} et ${net.lastUsable}.` : "Adresse privée, qui finit en général par .1."}>
            <input className="field h-11 tabular-nums" value={form.gatewayIp} inputMode="decimal" onChange={(e) => set({ gatewayIp: e.target.value })} />
          </Field>
          <p className="self-center text-ink-soft">
            Comptes d’accès au portail et revendeurs se règlent dans{" "}
            <Link className="font-medium text-ink underline" href={`/admin/settings/router-setup?router=${router.id}&etape=3`}>l’installation détaillée</Link>.
          </p>
        </div>
      </details>
    </div>
  );
}

function VpnSettings({ forms, router, onChange }: { forms: Forms; router: AssistantRouter; onChange: (f: Forms) => void }) {
  const { vpn } = forms;
  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="text-sm font-medium text-ink">Accès à ouvrir</legend>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {REMOTE_ACCESS_SERVICES.map(({ id, label }) => {
            const open = router.services.includes(id);
            return (
              <li key={id}>
                <label className={`flex min-h-14 items-center gap-3 text-sm ${open ? "text-ink-soft" : "cursor-pointer text-ink"}`}>
                  <input
                    type="checkbox"
                    disabled={open}
                    checked={open || vpn.services.includes(id)}
                    onChange={(e) => onChange({ ...forms, vpn: { ...vpn, services: e.target.checked ? [...vpn.services, id] : vpn.services.filter((s) => s !== id) } })}
                    className="h-5 w-5 accent-[var(--ink)]"
                  />
                  <span className="flex-1 font-medium">{label}</span>
                  <span className="tabular-nums text-ink-soft">{open ? "Déjà ouvert" : `${remoteAccessPriceFcfa(id, vpn.period).toLocaleString("fr-FR")} XOF`}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <div className="max-w-xs">
        <Field label="Durée" hint="Une période offerte ou déjà réglée n’est pas facturée de nouveau.">
          <select className="field h-11" value={vpn.period} onChange={(e) => onChange({ ...forms, vpn: { ...vpn, period: e.target.value as BillingPeriod } })}>
            {BILLING_PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
      </div>
    </div>
  );
}

function WanSettings({ forms, onChange }: { forms: Forms; onChange: (f: Forms) => void }) {
  const { wan } = forms;
  const set = (patch: Partial<Forms["wan"]>) => onChange({ ...forms, wan: { ...wan, ...patch } });
  return (
    <div className="space-y-6">
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Antennes branchées" hint={STARLINK_PAIRS.find((p) => p.cas === wan.cas)?.aide}>
          <select className="field h-11" value={wan.cas} onChange={(e) => set({ cas: e.target.value as typeof wan.cas })}>
            {STARLINK_PAIRS.map((p) => <option key={p.cas} value={p.cas}>{p.label}, {p.ratio}</option>)}
          </select>
        </Field>
        <Field label="État du routeur">
          <select className="field h-11" value={wan.mode} onChange={(e) => set({ mode: e.target.value as typeof wan.mode })}>
            <option value="complement">Hotspot déjà en place</option>
            <option value="complet">Routeur neuf ou réinitialisé</option>
          </select>
        </Field>
        <Field label="Prise internet 1"><input className="field h-11" value={wan.wan1Interface} onChange={(e) => set({ wan1Interface: e.target.value })} /></Field>
        <Field label="Prise internet 2"><input className="field h-11" value={wan.wan2Interface} onChange={(e) => set({ wan2Interface: e.target.value })} /></Field>
        <Field label="Réseau du hotspot" hint={wan.mode === "complet" ? "Facultatif sur un routeur neuf." : "Le nom du bridge de vos clients."}>
          <input className="field h-11" value={wan.lanInterface} onChange={(e) => set({ lanInterface: e.target.value })} />
        </Field>
      </div>
      <div className="border-y border-line">
        <Toggle checked={wan.detachWan2FromBridge} onChange={(detachWan2FromBridge) => set({ detachWan2FromBridge })} title="Retirer la prise 2 du réseau des clients" text="À cocher si elle servait jusqu’ici à vos clients." />
      </div>
    </div>
  );
}

/** Les tarifs déjà en vente, et l'ajout d'un nouveau. */
function TariffSettings({ form, router, onChange }: { form: HotspotForm; router: AssistantRouter; onChange: (f: HotspotForm) => void }) {
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState<DurationUnit>("d");
  const [price, setPrice] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const tariffs = tariffsOf(form, router);
  // Un tarif ajouté ici masquerait sur le portail ceux que tout le compte partage.
  const shared = router.tariffs.length > 0 && !router.tariffs.some((t) => t.owned);

  function add() {
    const result = addTariff(form, router, Number(amount), unit, price.trim() === "" ? NaN : Number(price));
    if (typeof result === "string") return setRefusal(result);
    setRefusal(null);
    setPrice("");
    onChange(result);
  }

  return (
    <div className="space-y-6">
      {tariffs.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {tariffs.map((t) => (
            <li key={`${t.amount}${t.unit}${t.name}`} className="flex min-h-12 items-center gap-3 text-sm">
              <span className="flex-1 font-medium text-ink">{tariffLabel(t)}{t.added && <span className="ml-2 font-normal text-ink-soft">nouveau</span>}</span>
              <span className="tabular-nums text-ink">{t.price > 0 ? `${t.price.toLocaleString("fr-FR")} XOF` : "Gratuit"}</span>
              {t.added ? (
                <button type="button" aria-label={`Retirer le tarif ${tariffLabel(t)}`} onClick={() => onChange({ ...form, added: form.added.filter((x) => x !== t) })} className="grid h-11 w-11 place-items-center rounded-lg text-ink-soft hover:bg-clay hover:text-ink">
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              ) : <span aria-hidden="true" className="w-11" />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-clay p-4 text-sm text-ink">Aucun tarif pour l’instant. Ajoutez le premier, par exemple une journée.</p>
      )}
      {shared ? (
        <p className="text-sm text-ink-soft">
          Ces tarifs sont partagés par tous vos routeurs. Pour en changer, passez par <Link href="/admin/packages" className="font-medium text-ink underline">la page Forfaits</Link>.
        </p>
      ) : (
        <form
          className="grid items-end gap-3 sm:grid-cols-[6rem_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Field label="Durée"><input className="field h-11 tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Unité">
            <select className="field h-11" value={unit} onChange={(e) => setUnit(e.target.value as DurationUnit)}>
              {TARIFF_UNITS.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </Field>
          <Field label="Prix en XOF"><input className="field h-11 tabular-nums" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Button type="submit" variant="outline" className="h-11"><Plus aria-hidden="true" className="h-4 w-4" />Ajouter</Button>
          {refusal && <p role="alert" className="text-sm text-err sm:col-span-4">{refusal}</p>}
        </form>
      )}
      {!shared && router.tariffs.length > 0 && <p className="text-sm text-ink-soft">Changer un prix ou retirer un tarif se fait sur <Link href="/admin/packages" className="font-medium text-ink underline">la page Forfaits</Link>.</p>}
    </div>
  );
}

export type Template = { id: string; name: string; isDefault: boolean };

function PortalSettings({ form, templates, onChange }: { form: HotspotForm; templates: Template[]; onChange: (f: HotspotForm) => void }) {
  if (!form.portal) return <p className="rounded-xl bg-clay p-4 text-sm text-ink">Le portail captif est désactivé à l’étape Réseau. Celui du routeur reste tel quel.</p>;
  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="text-sm font-medium text-ink">Modèle de page</legend>
        <div className="mt-2 divide-y divide-line border-y border-line">
          {templates.map((t) => (
            <label key={t.id} className="flex min-h-12 cursor-pointer items-center gap-3 text-sm">
              <input type="radio" name="modele" className="h-4 w-4 accent-[var(--ink)]" checked={form.templateId === t.id} onChange={() => onChange({ ...form, templateId: t.id })} />
              <span className="font-medium text-ink">{t.name}</span>
              {t.isDefault && <span className="text-ink-soft">par défaut</span>}
            </label>
          ))}
        </div>
        <Link href="/admin/settings/captive-templates" target="_blank" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-ink underline">Voir et personnaliser les modèles (nouvel onglet)</Link>
      </fieldset>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="WhatsApp d’assistance" hint="Affiché à vos clients. Laissez vide pour ne rien montrer.">
          <input className="field h-11" type="tel" value={form.whatsapp} placeholder="+225 00 00 00 00 00" onChange={(e) => onChange({ ...form, whatsapp: e.target.value })} />
        </Field>
        <Field label="Téléphone d’assistance">
          <input className="field h-11" type="tel" value={form.phone} placeholder="+225 00 00 00 00 00" onChange={(e) => onChange({ ...form, phone: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

/** Le hotspot se règle en trois écrans courts plutôt qu'en un long formulaire. */
export const HOTSPOT_PARTS = ["Réseau", "Tarifs", "Page et contact"] as const;
const PART_TITLES = ["Nommer et brancher le réseau", "Fixer les tarifs", "Préparer la page de connexion"];

const TITLES: Partial<Record<ConfigType, string>> = { vpn: "Choisir les accès à distance", multiwan: "Décrire vos deux arrivées internet" };

export default function SettingsStep({ type, forms, router, templates, part, onPart, onChange }: { type: ConfigType; forms: Forms; router: AssistantRouter; templates: Template[]; part: number; onPart: (p: number) => void; onChange: (f: Forms) => void }) {
  if (type === "vpn" || type === "multiwan") {
    return (
      <>
        <StepTitle title={TITLES[type]!}>Rien n’est envoyé au routeur à cette étape.</StepTitle>
        {type === "vpn" ? <VpnSettings forms={forms} router={router} onChange={onChange} /> : <WanSettings forms={forms} onChange={onChange} />}
      </>
    );
  }
  const set = (hotspot: HotspotForm) => onChange({ ...forms, hotspot });
  return (
    <>
      <Segments label="Réglages du hotspot" fill className="mb-6" value={String(part)} onChange={(v) => onPart(Number(v))} options={HOTSPOT_PARTS.map((label, i) => ({ value: String(i), label }))} />
      <StepTitle title={PART_TITLES[part]}>Rien n’est envoyé au routeur à cette étape.</StepTitle>
      {part === 0 && <HotspotSettings type={type} form={forms.hotspot} router={router} onChange={set} />}
      {part === 1 && <TariffSettings form={forms.hotspot} router={router} onChange={set} />}
      {part === 2 && <PortalSettings form={forms.hotspot} templates={templates} onChange={set} />}
    </>
  );
}
