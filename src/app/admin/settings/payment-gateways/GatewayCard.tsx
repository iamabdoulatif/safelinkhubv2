"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Image from "next/image";
import { Check, ChevronDown, Eye, EyeOff, HelpCircle } from "lucide-react";
import { savePaymentGateway } from "@/lib/payment-gateways/actions";
import { PROVIDER_LABELS as LABELS, PROVIDER_LOGOS as LOGOS, type Provider } from "@/lib/payment-gateways/providers";

/** Ce que fait vraiment chaque passerelle (Paystack et PawaPay n'ont pas
 *  d'encaissement au portail : retraits seulement). */
const ROLE: Record<Provider, { portal: boolean; payouts: boolean; text: string }> = {
  genius_pay: {
    portal: true,
    payouts: true,
    text: "Encaisse au portail : Wave, Orange Money, MTN, Moov, Djamo et carte Visa / Mastercard. Sert aussi aux retraits.",
  },
  saspay: {
    portal: true,
    payouts: true,
    text: "Encaisse au portail : Wave, MTN et Moov (PIN sur le téléphone), Orange (code #144*82#). Sert aussi aux retraits.",
  },
  sebpay: {
    portal: true,
    payouts: false,
    text: "Encaisse au portail : Wave, Orange Money, MTN et Moov. Demandez « l'API directe » dans app.sebpay.africa → API ; sans elle, le client passe par la page de paiement SebPay. Vos gains se retirent depuis app.sebpay.africa.",
  },
  feexpay: {
    portal: true,
    payouts: true,
    text: "Encaisse au portail : Wave, Orange Money et Djamo (page de l'opérateur), MTN et Moov (PIN sur le téléphone). Montant minimum : 100 XOF. Wave s'active d'abord dans app-v2.feexpay.me → Configuration. Sert aussi aux retraits (CI, BJ, SN, TG, BF, Congo).",
  },
  paydunya: {
    portal: true,
    payouts: false,
    text: "Encaisse au portail : Wave, Orange Money, MTN, Moov, Djamo et carte, sur la page de paiement PayDunya. Vos gains se retirent depuis votre compte PayDunya.",
  },
  paystack: {
    portal: false,
    payouts: true,
    text: "N'encaisse pas au portail. Retraits mobile money en GHS et KES seulement (Ghana, Kenya).",
  },
  pawapay: {
    portal: false,
    payouts: true,
    text: "N'encaisse pas au portail. Retraits mobile money en CI, SN, BF, BJ, CM, GA, CG et RDC.",
  },
};

// Genius Pay authentifie chaque appel avec deux clés (X-API-Key pk_live_… dans
// la colonne `merchantId`, X-API-Secret sk_live_… chiffrée dans `apiKey`).
// Paystack et PawaPay : un seul secret Bearer (colonne chiffrée).
type FieldCopy = {
  idLabel: string;
  idPlaceholder: string;
  /** Le 1er champ est une clé (masquée) et non un simple libellé. */
  idIsKey: boolean;
  idHint?: string;
  keyLabel: string;
  keyPlaceholder: string;
  keyHint: string;
};

const PAYOUT_KEY_COPY: Record<Exclude<Provider, "sebpay" | "paydunya">, { placeholder: string; hint: string }> = {
  genius_pay: {
    placeholder: "pk_payout_… (facultatif)",
    hint: "dash.geniuspay.ci → Payout. Secrète malgré son préfixe pk_. Retraits mobile money et carte Djamo dans 13 pays (CI, SN, BJ, ML, BF, TG, CM, GA, CG, GN, RDC, GH, GM).",
  },
  pawapay: {
    placeholder: "Jeton API PawaPay (facultatif)",
    hint: "Jeton du tableau de bord PawaPay avec les payouts activés. Vide = le jeton API.",
  },
  saspay: {
    placeholder: "sk_live_… à scope PAYOUT (facultatif)",
    hint: "Clé app.saspay.me → Développeur avec le scope PAYOUT ou BOTH ; l'IP du serveur SafeLinkHub doit être en liste blanche. Vide = la clé secrète.",
  },
  paystack: {
    placeholder: "sk_live_… (facultatif)",
    hint: "Clé secrète Paystack. Paystack ne vire qu'en GHS et KES vers le mobile money (Ghana, Kenya), pas en XOF. Vide = la clé secrète.",
  },
  feexpay: {
    placeholder: "fp_… (facultatif)",
    hint: "Vide = la clé API. FeexPay doit avoir activé les payouts de votre boutique, et l'IP du serveur SafeLinkHub doit être dans « IP List » (app-v2.feexpay.me).",
  },
};

const FIELDS: Record<Provider, FieldCopy> = {
  paystack: {
    idLabel: "Clé publique (optionnel)",
    idPlaceholder: "pk_live_…",
    idIsKey: true,
    keyLabel: "Clé secrète",
    keyPlaceholder: "sk_live_…",
    keyHint: "Clé secrète Paystack (Paramètres → API). Gardée chiffrée.",
  },
  pawapay: {
    idLabel: "Libellé (optionnel)",
    idPlaceholder: "PawaPay",
    idIsKey: false,
    idHint: "Repère interne, non utilisé pour l'authentification.",
    keyLabel: "Jeton API",
    keyPlaceholder: "Jeton PawaPay",
    keyHint: "Le jeton API du tableau de bord PawaPay (Authorization: Bearer). Gardé chiffré.",
  },
  saspay: {
    idLabel: "Libellé (optionnel)",
    idPlaceholder: "SasPay CI",
    idIsKey: false,
    idHint: "Repère interne, non utilisé pour l'authentification.",
    keyLabel: "Clé secrète",
    keyPlaceholder: "sk_live_…",
    keyHint:
      "La clé secrète de app.saspay.me → Développeur (Authorization: Bearer). Une sk_test_… bascule sur le sandbox. Gardée chiffrée.",
  },
  sebpay: {
    idLabel: "Clé publique",
    idPlaceholder: "pk_live_…",
    idIsKey: true,
    idHint: "La clé publique de app.sebpay.africa → API.",
    keyLabel: "Clé secrète",
    keyPlaceholder: "sk_live_…",
    keyHint: "La clé secrète de app.sebpay.africa → API. Gardée chiffrée.",
  },
  feexpay: {
    idLabel: "Identifiant de la boutique",
    idPlaceholder: "Ayg9lkjk…",
    idIsKey: false,
    idHint: "L'ID de votre boutique : app-v2.feexpay.me → Développeur.",
    keyLabel: "Clé API",
    keyPlaceholder: "fp_…",
    keyHint: "La clé API de production de app-v2.feexpay.me → Développeur. Gardée chiffrée.",
  },
  paydunya: {
    idLabel: "Libellé (optionnel)",
    idPlaceholder: "PayDunya CI",
    idIsKey: false,
    idHint: "Repère interne, non utilisé pour l'authentification.",
    keyLabel: "Clé privée",
    keyPlaceholder: "live_private_…",
    keyHint: "paydunya.com → Intégrez notre API → votre application, en mode production. Gardée chiffrée.",
  },
  genius_pay: {
    idLabel: "API Key",
    idPlaceholder: "pk_live_…",
    idIsKey: true,
    idHint: "La clé « API Key » de pay.genius.ci → Paramètres → API (en-tête X-API-Key).",
    keyLabel: "API Secret",
    keyPlaceholder: "sk_live_…",
    keyHint: "La clé « API Secret » de pay.genius.ci (en-tête X-API-Secret). Gardée chiffrée côté serveur.",
  },
};

const KEEP = "Laissez vide pour conserver, « - » pour l'effacer.";
const MASK = "••••••••••••";

/** Champ avec aide repliée derrière « ? » (les pavés d'aide permanents
 *  noyaient les champs). */
function Field({
  label,
  saved,
  hint,
  wide = false,
  children,
}: {
  label: string;
  saved?: boolean;
  hint?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const [help, setHelp] = useState(false);
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-xs font-medium text-ink-soft">{label}</span>
        {saved ? (
          <span className="inline-flex items-center gap-0.5 text-xs text-ok">
            <Check aria-hidden="true" className="h-3 w-3" /> enregistrée
          </span>
        ) : null}
        {hint ? (
          <button
            type="button"
            aria-expanded={help}
            aria-label={`Aide : ${label}`}
            onClick={() => setHelp((v) => !v)}
            className="ml-auto flex h-6 w-6 items-center justify-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
          >
            <HelpCircle aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {children}
      {hint && help ? <p className="mt-1 text-xs leading-5 text-ink-soft">{hint}</p> : null}
    </div>
  );
}

/** Champ secret : masqué, avec un bouton pour l'afficher le temps de vérifier. */
function SecretInput({
  name,
  placeholder,
  defaultValue,
  label,
}: {
  name: string;
  placeholder: string;
  defaultValue?: string;
  label: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        name={name}
        type={shown ? "text" : "password"}
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        className="field w-full pr-10"
      />
      <button
        type="button"
        aria-label={shown ? `Masquer ${label}` : `Afficher ${label}`}
        aria-pressed={shown}
        onClick={() => setShown((v) => !v)}
        className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft hover:bg-clay hover:text-ink"
      >
        {shown ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
      </button>
    </div>
  );
}

/**
 * Une passerelle = une ligne d'une liste qui se déplie (accordéon exclusif
 * natif `<details name>`) : logo, rôle, clés renseignées et interrupteur
 * visibles fermés ; les champs s'ouvrent au toucher.
 */
export default function GatewayCard({
  provider,
  merchantId,
  enabled,
  hasApiKey,
  hasApiKeyV4 = false,
  hasWebhookSecretV4 = false,
  hasPayoutKey = false,
  salesToPayoutWallet = false,
  webhookUrl,
}: {
  provider: Provider;
  merchantId: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasApiKeyV4?: boolean;
  hasWebhookSecretV4?: boolean;
  hasPayoutKey?: boolean;
  salesToPayoutWallet?: boolean;
  /** URL du webhook de l'org, à coller chez Genius Pay (v4) ou FeexPay. */
  webhookUrl?: string;
}) {
  const [state, formAction, pending] = useActionState(savePaymentGateway, undefined);
  const [isEnabled, setIsEnabled] = useState(enabled);
  const ref = useRef<HTMLDetailsElement>(null);
  const logo = LOGOS[provider];
  const fields = FIELDS[provider];
  const role = ROLE[provider];
  const genius = provider === "genius_pay";
  const keys = genius
    ? [hasApiKey, hasApiKeyV4, hasWebhookSecretV4, hasPayoutKey]
    : provider === "sebpay"
      ? [Boolean(merchantId), hasApiKey]
      : provider === "feexpay"
        ? [Boolean(merchantId), hasApiKey, hasWebhookSecretV4]
        : provider === "paydunya"
        ? [hasApiKey, hasApiKeyV4, hasWebhookSecretV4]
        : [hasApiKey, hasPayoutKey];
  const keysSet = keys.filter(Boolean).length;

  // Lien « Réglages » (#passerelle-…) : ouvre la bonne ligne.
  useEffect(() => {
    const sync = () => {
      if (window.location.hash === `#passerelle-${provider}` && ref.current) ref.current.open = true;
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [provider]);

  // Une erreur s'affiche dans la ligne : l'ouvrir pour qu'elle se voie.
  useEffect(() => {
    if (state?.error && ref.current) ref.current.open = true;
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="provider" value={provider} />
      <details ref={ref} name="passerelles" id={`passerelle-${provider}`} className="group scroll-mt-24">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-clay/40 [&::-webkit-details-marker]:hidden">
          <span className="flex h-8 w-24 shrink-0 items-center sm:w-28">
            <Image src={logo.src} alt={LABELS[provider]} width={logo.width} height={logo.height} className="h-7 w-auto max-w-full object-contain object-left" />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {role.portal ? (
              <>
                <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-slate-deep">Portail</span>
                {role.payouts ? (
                  <span className="rounded-full border border-line px-2 py-0.5 text-xs font-bold text-ink">Retraits</span>
                ) : null}
              </>
            ) : (
              <span className="rounded-full border border-line px-2 py-0.5 text-xs font-bold text-ink-soft">Retraits seulement</span>
            )}
            <span className={`text-xs ${keysSet === keys.length ? "text-ok" : "text-ink-soft"}`}>
              clés {keysSet}/{keys.length}
            </span>
            {state?.success && !pending ? (
              <span className="inline-flex items-center gap-0.5 text-xs text-ok">
                <Check aria-hidden="true" className="h-3 w-3" /> Enregistré
              </span>
            ) : null}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            aria-label={`${isEnabled ? "Désactiver" : "Activer"} ${LABELS[provider]}`}
            title={isEnabled ? "Activée" : "Désactivée"}
            disabled={pending}
            onClick={(e) => {
              // Dans le <summary> : ne pas déplier, et enregistrer tout de suite.
              e.preventDefault();
              e.stopPropagation();
              const form = e.currentTarget.form;
              flushSync(() => setIsEnabled((v) => !v));
              form?.requestSubmit();
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:opacity-60 ${
              isEnabled ? "bg-brand" : "bg-clay"
            }`}
          >
            <input type="checkbox" name="enabled" checked={isEnabled} readOnly tabIndex={-1} className="sr-only" />
            <span
              className={`inline-block h-4.5 w-4.5 transform rounded-full bg-paper shadow transition-transform ${
                isEnabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
          <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-soft transition-transform duration-150 group-open:rotate-180" />
        </summary>

        <div className="border-t border-line px-4 pb-4 pt-3">
          <p className="text-xs leading-5 text-ink-soft">{role.text}</p>

          {state?.error ? (
            <p className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-xs text-err">{state.error}</p>
          ) : null}

          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={fields.idLabel} hint={fields.idHint}>
              {fields.idIsKey ? (
                <SecretInput name="merchantId" label={fields.idLabel} defaultValue={merchantId ?? ""} placeholder={fields.idPlaceholder} />
              ) : (
                <input
                  name="merchantId"
                  defaultValue={merchantId ?? ""}
                  placeholder={fields.idPlaceholder}
                  autoComplete="off"
                  aria-label={fields.idLabel}
                  className="field w-full"
                />
              )}
            </Field>
            <Field label={fields.keyLabel} saved={hasApiKey} hint={`${fields.keyHint} Laissez vide pour conserver.`}>
              <SecretInput name="apiKey" label={fields.keyLabel} placeholder={hasApiKey ? MASK : fields.keyPlaceholder} />
            </Field>

            {genius ? (
              <>
                <Field
                  label="Clé API v4 (Orange · MTN · Moov)"
                  saved={hasApiKeyV4}
                  hint={`La clé secrète d'une application de dash.geniuspay.ci (onglet Intégration). Avec elle, le portail ouvre directement l'app Orange Money, MTN MoMo ou Moov Money (ou envoie la demande de code PIN / OTP) au lieu d'une page web. ${KEEP}`}
                >
                  <SecretInput name="apiKeyV4" label="Clé API v4" placeholder={hasApiKeyV4 ? MASK : "sk_live_… (facultatif)"} />
                </Field>
                <Field
                  label="Secret webhook v4"
                  saved={hasWebhookSecretV4}
                  hint={`Confirme instantanément les paiements Orange / MTN / Moov (sinon : sous 2 minutes). ${KEEP}`}
                >
                  <SecretInput name="webhookSecretV4" label="Secret webhook v4" placeholder={hasWebhookSecretV4 ? MASK : "whsec_… (facultatif)"} />
                </Field>
                {webhookUrl ? (
                  <Field label="URL du webhook v4" wide hint="À coller dans dash.geniuspay.ci → votre application → Intégration → Webhooks.">
                    <input
                      readOnly
                      value={webhookUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="URL du webhook GeniusPay v4"
                      className="field w-full font-mono text-xs"
                    />
                  </Field>
                ) : null}
              </>
            ) : null}

            {provider === "feexpay" ? (
              <>
                <Field
                  label="Secret du webhook"
                  saved={hasWebhookSecretV4}
                  hint={`Affiché une seule fois par FeexPay à la création du webhook (mode « Signature HMAC »). Recommandé : il protège les confirmations et rattrape un paiement dont la réponse s'est perdue. ${KEEP}`}
                >
                  <SecretInput name="webhookSecretV4" label="Secret du webhook" placeholder={hasWebhookSecretV4 ? MASK : "fxp_whsec_…"} />
                </Field>
                {webhookUrl ? (
                  <Field label="URL du webhook" hint="À coller dans app-v2.feexpay.me → Webhook. Sans elle, le paiement est confirmé par sondage.">
                    <input
                      readOnly
                      value={webhookUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="URL du webhook FeexPay"
                      className="field w-full font-mono text-xs"
                    />
                  </Field>
                ) : null}
              </>
            ) : null}

            {provider === "paydunya" ? (
              <>
                <Field label="Clé principale" saved={hasApiKeyV4} hint={`« Master Key » de votre application PayDunya. ${KEEP}`}>
                  <SecretInput name="apiKeyV4" label="Clé principale" placeholder={hasApiKeyV4 ? MASK : "Master Key"} />
                </Field>
                <Field label="Token" saved={hasWebhookSecretV4} hint={`« Token » de la même application PayDunya. ${KEEP}`}>
                  <SecretInput name="webhookSecretV4" label="Token" placeholder={hasWebhookSecretV4 ? MASK : "Token"} />
                </Field>
              </>
            ) : null}

            {provider === "sebpay" || provider === "paydunya" ? null : (
              <Field
                label="Clé de retrait (payout)"
                saved={hasPayoutKey}
                wide={!genius}
                hint={`${PAYOUT_KEY_COPY[provider].hint} Sert aux retraits (Finances → Solde flottant). ${KEEP}`}
              >
                <SecretInput name="payoutKey" label="Clé de retrait" placeholder={hasPayoutKey ? MASK : PAYOUT_KEY_COPY[provider].placeholder} />
              </Field>
            )}

            {genius ? (
              <label className="flex items-start gap-2 text-sm text-ink sm:col-span-2">
                <input type="checkbox" name="salesToPayoutWallet" defaultChecked={salesToPayoutWallet} className="mt-0.5 h-4 w-4 accent-brand" />
                <span>
                  Verser mes ventes directement dans mon wallet de retrait
                  <span className="mt-1 block text-xs text-ink-soft">
                    Les ventes Orange / MTN / Moov du portail (clé v4 requise) arrivent dans votre wallet
                    payout, retirables d&apos;ici. Wave n&apos;est pas concerné. Nouvelles ventes seulement.
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={pending} className="btn btn-md btn-secondary w-full sm:w-auto">
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </div>
      </details>
    </form>
  );
}
