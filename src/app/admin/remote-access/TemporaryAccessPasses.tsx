"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { createTemporaryAccessGrant, revokeTemporaryAccessGrant } from "@/lib/remote-access/grant-actions";
import { REMOTE_ACCESS_SERVICES } from "@/lib/billing/remote-access-gate-config";
import { TEMPORARY_ACCESS_DURATIONS } from "@/lib/remote-access/grant-durations";

export type Grant = {
  id: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  routerId: string | null;
  routerName: string | null;
  services: string[];
  durationKey: string;
  startsAt: Date;
  expiresAt: Date;
  status: string;
  reason: string;
  note: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
};

export type Organization = { id: string; name: string; slug: string };
export type GrantRouter = { id: string; name: string; orgId: string };

const reasonLabels: Record<string, string> = {
  promo: "Promotion",
  referral: "Parrainage",
  reward: "Récompense",
  support: "Support",
  operations: "Intervention technique",
  other: "Autre",
};

function dateTime(value: Date) {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function servicesLabel(services: string[]) {
  return services.length === 0 ? "Tous les services" : services.map((service) => REMOTE_ACCESS_SERVICES.find((item) => item.id === service)?.label ?? service).join(" · ");
}

/* Case ou pastille à cocher : la cible est toute l'étiquette, l'anneau de
   focus aussi (le contrôle natif des durées est masqué). */
const choice =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-paper px-3 text-sm text-ink hover:border-line-strong has-[:checked]:border-ink has-[:checked]:bg-clay has-[:checked]:font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

export default function TemporaryAccessPasses({
  organizations,
  routers,
  grants,
}: {
  organizations: Organization[];
  routers: GrantRouter[];
  grants: Grant[];
}) {
  const firstOrg = organizations[0]?.id ?? "";
  const [selectedOrg, setSelectedOrg] = useState(firstOrg);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  /* React vide le formulaire après l'action : l'état suit, sinon les routeurs
     proposés restaient ceux de l'organisation précédente. */
  const [state, action, pending] = useActionState(
    async (previous: Awaited<ReturnType<typeof createTemporaryAccessGrant>> | undefined, data: FormData) => {
      const result = await createTemporaryAccessGrant(previous, data);
      setSelectedOrg(firstOrg);
      setSelectedServices([]);
      return result;
    },
    undefined,
  );
  const orgRouters = routers.filter((router) => router.orgId === selectedOrg);

  function toggleService(service: string) {
    setSelectedServices((current) => current.includes(service) ? current.filter((item) => item !== service) : [...current, service]);
  }

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <form action={action} className="grid content-start gap-5 sm:grid-cols-2">
        <Field id="pass-org" label="Organisation" className="min-w-0">
          <Select name="orgId" value={selectedOrg} onChange={(event) => setSelectedOrg(event.target.value)} required>
            {organizations.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.slug}</option>)}
          </Select>
        </Field>
        <Field
          id="pass-router"
          label="Routeur"
          className="min-w-0"
          hint={orgRouters.length === 0 ? "Cette organisation n’a aucun routeur enregistré. Choisissez celle qui possède le routeur pour en cibler un." : undefined}
        >
          <Select name="routerId">
            <option value="">Tous les routeurs de l&apos;organisation</option>
            {orgRouters.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}
          </Select>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="text-[13px] font-medium text-ink">Durée</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2 md:grid-cols-4">
            {Object.entries(TEMPORARY_ACCESS_DURATIONS).map(([key, duration]) => (
              <label key={key} className={`${choice} justify-center`}>
                <input type="radio" name="durationKey" value={key} defaultChecked={key === "hour_1"} className="sr-only" />
                {duration.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="sm:col-span-2">
          <legend className="text-[13px] font-medium text-ink">
            Services <span className="font-normal text-ink-soft">(aucun coché : tous)</span>
          </legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {REMOTE_ACCESS_SERVICES.map((service) => (
              <label key={service.id} className={choice}>
                <input
                  type="checkbox"
                  name="services"
                  value={service.id}
                  checked={selectedServices.includes(service.id)}
                  onChange={() => toggleService(service.id)}
                  className="h-4 w-4 shrink-0 accent-[var(--ink)]"
                />
                {service.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field id="pass-reason" label="Motif">
          <Select name="reason" defaultValue="promo">
            {Object.entries(reasonLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field id="pass-note" label="Note" required className="sm:col-span-2">
          <Textarea name="note" required rows={2} placeholder="Ex. parrainage de la campagne de juillet" />
        </Field>
        <div className="space-y-3 sm:col-span-2">
          <button type="submit" disabled={pending || !selectedOrg} className="btn btn-md btn-primary w-full sm:w-auto">
            {pending ? "Attribution…" : "Attribuer le pass gratuit"}
          </button>
          <p className="text-[13px] text-ink-soft">Réutilisable jusqu’à la fin de la durée, sans débit Safecoin.</p>
          <div role="status" aria-live="polite" className="text-sm">
            {state && "error" in state && <p className="rounded-lg bg-err-soft px-3 py-2 text-err">{state.error}</p>}
            {state && "success" in state && (
              <p className="flex items-center gap-2 rounded-lg bg-ok-soft px-3 py-2 text-ok">
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> Pass attribué et activé.
              </p>
            )}
          </div>
        </div>
      </form>

      <section aria-label="Passes récents" className="min-w-0">
        <h3 className="text-[13px] font-medium text-ink">Passes récents</h3>
        {grants.length === 0 ? (
          <p className="mt-1.5 rounded-xl border border-line px-4 py-6 text-center text-sm text-ink-soft">Aucun pass attribué.</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-line-soft rounded-xl border border-line">
            {grants.slice(0, 15).map((grant) => <GrantRow key={grant.id} grant={grant} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function GrantRow({ grant }: { grant: Grant }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = grant.status === "active" || grant.status === "scheduled";
  const revoked = grant.status === "revoked";
  async function revoke() {
    if (!reason.trim()) return;
    setPending(true);
    setError(null);
    const result = await revokeTemporaryAccessGrant(grant.id, reason);
    if ("success" in result) router.refresh();
    else setError(result.error ?? "Révocation refusée.");
    setPending(false);
  }
  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm font-medium text-ink [overflow-wrap:anywhere]">{grant.orgName}</p>
        <span className={`shrink-0 rounded-md px-1.5 text-xs font-medium leading-5 ${active ? "bg-ok-soft text-ok" : revoked ? "bg-err-soft text-err" : "bg-clay text-ink-soft"}`}>
          {active ? "Actif" : revoked ? "Révoqué" : "Expiré"}
        </span>
      </div>
      <p className="mt-0.5 text-[13px] leading-5 text-ink-soft">
        {reasonLabels[grant.reason] ?? grant.reason} · {grant.routerName ?? "Tous les routeurs"} · {servicesLabel(grant.services)}
      </p>
      <p className="text-[13px] leading-5 text-ink-soft">
        {active ? "Expire" : "Expirait"} le {dateTime(grant.expiresAt)}
        {grant.note ? ` · ${grant.note}` : ""}
      </p>
      {active && (
        <div className="mt-2 flex gap-2">
          <Input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Motif de révocation"
            aria-label={`Motif de révocation pour ${grant.orgName}`}
            className="min-w-0 flex-1"
          />
          <button type="button" disabled={pending || !reason.trim()} onClick={revoke} className="btn btn-md btn-outline shrink-0 text-err">
            Révoquer
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-err">{error}</p>}
    </li>
  );
}
