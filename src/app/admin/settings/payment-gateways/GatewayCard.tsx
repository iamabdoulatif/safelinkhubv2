"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { savePaymentGateway } from "@/lib/payment-gateways/actions";
import type { Provider } from "@/lib/payment-gateways/providers";

// Paystack/Genius Pay/PawaPay/SasPay logos are full wordmarks (icon + brand
// name baked in, or a pure text logo for PawaPay) — shown alone, no separate
// label needed.
const LOGOS: Record<Provider, { src: string; width: number; height: number; standalone: boolean } | null> = {
  paystack: { src: "/Paystack.png", width: 1354, height: 626, standalone: true },
  genius_pay: { src: "/geniuspay.svg", width: 712, height: 205, standalone: true },
  pawapay: { src: "/pawapay.svg", width: 714, height: 153, standalone: true },
  saspay: { src: "/saspay.jpeg", width: 409, height: 123, standalone: true },
};

const LABELS: Record<Provider, string> = {
  genius_pay: "Genius Pay",
  paystack: "Paystack",
  pawapay: "PawaPay",
  saspay: "SasPay",
};

const ACCENTS: Record<Provider, string> = {
  genius_pay: "hover:ring-line-soft",
  paystack: "hover:ring-line-soft",
  pawapay: "hover:ring-line-soft",
  saspay: "hover:ring-line-soft",
};

const SUBTITLES: Record<Provider, string> = {
  paystack: "Couvre Wave, Orange Money, Moov Money, MTN MoMo et carte bancaire en interne.",
  genius_pay: "Couvre Wave, Orange Money, Moov Money, MTN MoMo et carte bancaire en interne.",
  pawapay: "Couvre Wave, Orange Money, Moov Money, MTN MoMo et carte bancaire en interne.",
  saspay: "Agrégateur mobile money CI : MTN (push USSD), Moov, Orange Money et Wave. Devient la passerelle du portail une fois activée.",
};

// Each aggregator issues a different credential pair, so the two form fields
// are labelled per-provider. Genius Pay authenticates every API call with TWO
// keys sent as headers — X-API-Key (publishable, pk_live_…) and X-API-Secret
// (secret, sk_live_…) — and has no "merchant id" (see pay.genius.ci/doc), so
// its keys live at Paramètres → API on pay.genius.ci, not on the Transactions
// page. The first field maps to the plaintext `merchantId` column (fine for the
// publishable X-API-Key) and the second to the encrypted `apiKey` column (the
// X-API-Secret, which must stay server-side). Paystack and PawaPay authenticate
// with a single Bearer secret (the encrypted key column).
type FieldCopy = {
  idLabel: string;
  idPlaceholder: string;
  idHint?: string;
  keyLabel: string;
  keyPlaceholder: string;
  keyHint: string;
};

// Clé de retrait par fournisseur. Hors GeniusPay, la clé API de collecte sert
// aussi aux retraits si ce champ reste vide (passerelle activée).
const PAYOUT_KEY_COPY: Record<Provider, { placeholder: string; hint: string }> = {
  genius_pay: {
    placeholder: "pk_payout_… (facultatif)",
    hint: "dash.geniuspay.ci → Payout. Secrète malgré son préfixe pk_. Retraits mobile money et carte Djamo dans 13 pays (CI, SN, BJ, ML, BF, TG, CM, GA, CG, GN, RDC, GH, GM).",
  },
  pawapay: {
    placeholder: "Jeton API PawaPay (facultatif)",
    hint: "Jeton du tableau de bord PawaPay avec les payouts activés. Vide = le jeton API ci-dessus. Mobile money en CI, SN, BF, BJ, CM, GA, CG, RDC.",
  },
  saspay: {
    placeholder: "sk_live_… à scope PAYOUT (facultatif)",
    hint: "Clé app.saspay.me → Développeur avec le scope PAYOUT ou BOTH ; l'IP du serveur SafeLinkHub doit être en liste blanche. Vide = la clé secrète ci-dessus.",
  },
  paystack: {
    placeholder: "sk_live_… (facultatif)",
    hint: "Clé secrète Paystack. Paystack ne vire qu'en GHS et KES vers le mobile money (Ghana, Kenya), pas en XOF. Vide = la clé API ci-dessus.",
  },
};

const FIELDS: Record<Provider, FieldCopy> = {
  paystack: {
    idLabel: "Clé publique (optionnel)",
    idPlaceholder: "pk_live_…",
    keyLabel: "Clé secrète",
    keyPlaceholder: "sk_live_…",
    keyHint: "Clé secrète Paystack (Paramètres → API). Gardée chiffrée — laissez vide pour conserver.",
  },
  pawapay: {
    idLabel: "Libellé (optionnel)",
    idPlaceholder: "PawaPay",
    idHint: "Repère interne — non utilisé pour l'authentification.",
    keyLabel: "Jeton API",
    keyPlaceholder: "Jeton PawaPay",
    keyHint: "Le jeton API du tableau de bord PawaPay (envoyé en Authorization: Bearer). Gardé chiffré — laissez vide pour conserver.",
  },
  saspay: {
    idLabel: "Libellé (optionnel)",
    idPlaceholder: "SasPay CI",
    idHint: "Repère interne — non utilisé pour l'authentification.",
    keyLabel: "Clé secrète",
    keyPlaceholder: "sk_live_…",
    keyHint:
      "La clé secrète de app.saspay.me → Développeur (envoyée en Authorization: Bearer). Une sk_test_… bascule sur le sandbox. Gardée chiffrée — laissez vide pour conserver.",
  },
  genius_pay: {
    idLabel: "API Key",
    idPlaceholder: "pk_live_…",
    idHint: "La clé « API Key » de pay.genius.ci → Paramètres → API (envoyée en en-tête X-API-Key).",
    keyLabel: "API Secret",
    keyPlaceholder: "sk_live_…",
    keyHint:
      "La clé « API Secret » de pay.genius.ci (en-tête X-API-Secret). Gardée chiffrée côté serveur — laissez vide pour conserver la clé actuelle.",
  },
};

export default function GatewayCard({
  provider,
  merchantId,
  enabled,
  hasApiKey,
  hasApiKeyV4 = false,
  hasWebhookSecretV4 = false,
  hasPayoutKey = false,
  salesToPayoutWallet = false,
  webhookV4Url,
}: {
  provider: Provider;
  merchantId: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasApiKeyV4?: boolean;
  hasWebhookSecretV4?: boolean;
  hasPayoutKey?: boolean;
  salesToPayoutWallet?: boolean;
  /** URL du webhook v4 de l'org, à coller dans dash.geniuspay.ci. */
  webhookV4Url?: string;
}) {
  const [state, formAction, pending] = useActionState(savePaymentGateway, undefined);
  const [isEnabled, setIsEnabled] = useState(enabled);
  const logo = LOGOS[provider];
  const fields = FIELDS[provider];

  return (
    <form
      id={`passerelle-${provider}`}
      action={formAction}
      className={`scroll-mt-24 border border-line bg-paper p-5 ring-1 ring-transparent transition-shadow ${ACCENTS[provider]}`}
    >
      <input type="hidden" name="provider" value={provider} />

      <div className="flex items-center justify-between gap-3">
        <div className="flex h-9 items-center gap-2">
          {logo ? (
            <>
              <Image
                src={logo.src}
                alt={LABELS[provider]}
                width={logo.width}
                height={logo.height}
                className={logo.standalone ? "h-7 w-auto object-contain" : "h-8 w-8 object-contain"}
              />
              {!logo.standalone && (
                <span className="font-semibold text-ink">{LABELS[provider]}</span>
              )}
            </>
          ) : (
            <span className="font-display text-lg font-bold text-ink">{LABELS[provider]}</span>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isEnabled}
          aria-label={`Activer ${LABELS[provider]}`}
          onClick={() => setIsEnabled((v) => !v)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 ${
            isEnabled ? "bg-brand" : "bg-clay"
          }`}
        >
          <input type="checkbox" name="enabled" checked={isEnabled} readOnly className="sr-only" />
          <span
            className={`inline-block h-4.5 w-4.5 transform rounded-full bg-paper shadow transition-transform ${
              isEnabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      <p className="mt-3 text-xs text-ink-soft">{SUBTITLES[provider]}</p>

      <p className="mt-2 text-xs font-medium">
        <span className={isEnabled ? "text-ok" : "text-ink-soft"}>
          {isEnabled ? "Activée" : "Désactivée"}
        </span>
      </p>

      {state?.success && (
        <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-clay px-3 py-2 text-xs text-ok">
          <Check className="h-3.5 w-3.5" /> Enregistré
        </p>
      )}
      {state?.error && (
        <p className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-xs text-err">
          {state.error}
        </p>
      )}

      <div className="mt-4 space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-soft">
            {fields.idLabel}
          </label>
          <input
            name="merchantId"
            defaultValue={merchantId ?? ""}
            placeholder={fields.idPlaceholder}
            autoComplete="off"
            className="field w-full"
          />
          {fields.idHint && (
            <p className="mt-1 text-xs text-ink-soft">{fields.idHint}</p>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-soft">
            {fields.keyLabel} {hasApiKey && <span className="text-ok">(déjà enregistrée)</span>}
          </label>
          <input
            name="apiKey"
            type="password"
            placeholder={hasApiKey ? "••••••••••••" : fields.keyPlaceholder}
            autoComplete="off"
            className="field w-full"
          />
          <p className="mt-1 text-xs text-ink-soft">{fields.keyHint}</p>
        </div>
        {provider === "genius_pay" && (
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-soft">
              Clé API v4 (Orange · MTN · Moov){" "}
              {hasApiKeyV4 && <span className="text-ok">(déjà enregistrée)</span>}
            </label>
            <input
              name="apiKeyV4"
              type="password"
              placeholder={hasApiKeyV4 ? "••••••••••••" : "sk_live_… (facultatif)"}
              autoComplete="off"
              className="field w-full"
            />
            <p className="mt-1 text-xs text-ink-soft">
              La clé secrète d&apos;une application de dash.geniuspay.ci (onglet Intégration). Avec elle,
              le portail ouvre directement l&apos;app Orange Money, MTN MoMo ou Moov Money (ou envoie la
              demande de code PIN / OTP) au lieu d&apos;une page web. Laissez vide pour conserver, « - »
              pour l&apos;effacer.
            </p>
          </div>
        )}
        {provider === "genius_pay" && (
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-soft">
              Secret webhook v4{" "}
              {hasWebhookSecretV4 && <span className="text-ok">(déjà enregistré)</span>}
            </label>
            <input
              name="webhookSecretV4"
              type="password"
              placeholder={hasWebhookSecretV4 ? "••••••••••••" : "whsec_… (facultatif)"}
              autoComplete="off"
              className="field w-full"
            />
            {webhookV4Url && (
              <>
                <p className="mt-2 text-xs text-ink-soft">
                  URL à renseigner dans dash.geniuspay.ci → votre application → Intégration → Webhooks :
                </p>
                <input
                  readOnly
                  value={webhookV4Url}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="URL du webhook GeniusPay v4"
                  className="field mt-1 w-full font-mono text-xs"
                />
              </>
            )}
            <p className="mt-1 text-xs text-ink-soft">
              Confirme instantanément les paiements Orange / MTN / Moov (sinon : sous 2 minutes). Laissez
              vide pour conserver, « - » pour l&apos;effacer.
            </p>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-soft">
            Clé de retrait (payout){" "}
            {hasPayoutKey && <span className="text-ok">(déjà enregistrée)</span>}
          </label>
          <input
            name="payoutKey"
            type="password"
            placeholder={hasPayoutKey ? "••••••••••••" : PAYOUT_KEY_COPY[provider].placeholder}
            autoComplete="off"
            className="field w-full"
          />
          <p className="mt-1 text-xs text-ink-soft">
            {PAYOUT_KEY_COPY[provider].hint} Sert à la section « Retrait des gains » plus bas. Laissez
            vide pour conserver, « - » pour l&apos;effacer.
          </p>
        </div>
        {provider === "genius_pay" && (
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              name="salesToPayoutWallet"
              defaultChecked={salesToPayoutWallet}
              className="mt-0.5"
            />
            <span>
              Verser mes ventes directement dans mon wallet de retrait
              <span className="mt-1 block text-xs text-ink-soft">
                Les ventes Orange / MTN / Moov du portail (clé v4 requise) arrivent dans votre wallet
                payout, retirables d&apos;ici, au lieu de votre solde d&apos;encaissement GeniusPay.
                Wave n&apos;est pas concerné. S&apos;applique aux nouvelles ventes seulement.
              </span>
            </span>
          </label>
        )}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="btn btn-md btn-secondary mt-4 w-full"
      >
        {pending ? "Enregistrement..." : "Enregistrer"}
      </button>
    </form>
  );
}
