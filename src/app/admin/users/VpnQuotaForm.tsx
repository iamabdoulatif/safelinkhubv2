"use client";

import { useActionState, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Field, Select } from "@/components/ui/Field";
import { updateOrganizationVpnQuota } from "@/lib/billing/actions";
import { ROUTER_QUOTA_INHERIT, VPN_QUOTA_GRANT_OPTIONS } from "@/lib/billing/vpn-quota";

export type QuotaRouter = { id: string; name: string; quotaLabel: string };

const timed = VPN_QUOTA_GRANT_OPTIONS.filter((option) => option.durationMs !== null || option.months !== null);
const open = VPN_QUOTA_GRANT_OPTIONS.filter((option) => option.durationMs === null && option.months === null);

export default function VpnQuotaForm({
  userId,
  routers,
}: {
  userId: string;
  /* Routeurs de l'organisation. Un compte peut en porter plusieurs et n'avoir
     qu'une zone offerte : sans cette portée, offrir un mois les offrait tous. */
  routers: QuotaRouter[];
}) {
  const [routerId, setRouterId] = useState("");
  /* React vide le formulaire après l'action, sans toucher à l'état : la liste
     « Pour » revenait à toute l'organisation alors que l'aide, dessous, citait
     encore le routeur choisi. On remet l'état au même point. */
  const [state, formAction, pending] = useActionState(
    async (previous: Awaited<ReturnType<typeof updateOrganizationVpnQuota>> | null, data: FormData) => {
      const result = await updateOrganizationVpnQuota(previous, data);
      setRouterId("");
      return result;
    },
    null,
  );
  const cible = routers.find((router) => router.id === routerId);

  return (
    <form action={formAction} className="mt-3 space-y-4">
      <input type="hidden" name="userId" value={userId} />

      {/* Ordre de lecture = ordre du geste : on choisit CE qu'on donne, puis
          À QUI (tout le compte ou une zone), puis on applique. */}
      <Field id="vpn-grant" label="Accès à donner" hint="Un accès gratuit ne débite jamais Safecoin.">
        <Select name="grant" required disabled={pending}>
          {/* Rien de présélectionné : « Appliquer » touché trop vite offrait
              une heure de VPN. */}
          <option value="">Choisir…</option>
          <optgroup label="Gratuit pour une durée">
            {timed.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </optgroup>
          <optgroup label="Sans échéance">
            {open.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </optgroup>
          {/* Seule façon de RETIRER une surcharge de routeur : sans elle, un
              routeur doté une fois ne pouvait plus revenir au quota du compte. */}
          {cible && (
            <optgroup label="Retirer la surcharge">
              <option value={ROUTER_QUOTA_INHERIT}>Suivre l&apos;organisation</option>
            </optgroup>
          )}
        </Select>
      </Field>

      {/* Dire à QUI l'on donne, et ce que cette cible a déjà : appliquer un
          quota sans voir la portée choisie est la façon d'offrir tout un parc. */}
      {routers.length > 0 && (
        <Field
          id="vpn-scope"
          label="Pour"
          hint={cible ? `Accès actuel de ${cible.name} : ${cible.quotaLabel}.` : "S’applique à tous les routeurs du compte."}
        >
          <Select name="routerId" value={routerId} onChange={(event) => setRouterId(event.target.value)} disabled={pending}>
            <option value="">
              {routers.length > 1 ? `Toute l’organisation (${routers.length} routeurs)` : "Toute l’organisation"}
            </option>
            {routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}
          </Select>
        </Field>
      )}

      <button type="submit" disabled={pending} className="btn btn-md btn-primary w-full">
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {pending ? "Application…" : "Appliquer"}
      </button>

      <div role="status" aria-live="polite" className="text-sm">
        {!pending && state?.success && (
          <p className="flex items-center gap-2 rounded-lg bg-ok-soft px-3 py-2 text-ok">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> Accès mis à jour.
          </p>
        )}
        {!pending && state && !state.success && (
          <p className="rounded-lg bg-err-soft px-3 py-2 text-err">{state.error}</p>
        )}
      </div>
    </form>
  );
}
