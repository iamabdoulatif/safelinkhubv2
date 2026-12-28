"use client";

// TEMPORAIRE — modal de monétisation manuelle de l'Auto-Setup. S'affiche
// quand un utilisateur non superadmin (et non encore autorisé) tente de
// lancer l'auto-setup. Met en avant le paiement GeniusPay (déblocage
// AUTOMATIQUE au webhook) comme action unique et rapide ; le paiement manuel
// (preuve + validation admin) est replié en secondaire.
// TODO: Remplacer par système de paiement intégré.

import { useEffect, useState, useTransition } from "react";
import {
  Lock,
  Loader2,
  CheckCircle2,
  ExternalLink,
  CreditCard,
  ShieldCheck,
  ChevronDown,
  Wallet,
  X,
} from "lucide-react";
import { saveSetupDraft } from "./setup-draft";
import {
  PAYMENT_METHODS,
  type PaymentMethodId,
  autoSetupPriceFcfa,
  formatFcfa,
  offerLabel,
  type AutoSetupOffer,
  type AutoSetupPrices,
} from "@/lib/billing/auto-setup-gate-config";
import type { IntlProvider } from "@/lib/billing/international-providers";
import IntlPayButtons from "@/components/billing/IntlPayButtons";
import {
  submitAutoSetupAuthorizationRequest,
  getAutoSetupGateConfigPublic,
  startAutoSetupPayment,
  getAutoSetupBalancesPublic,
  payAutoSetupFromBalance,
} from "@/lib/billing/auto-setup-authorization-actions";
import { useTr } from "@/lib/i18n/phrases/client";

type PublicConfig = {
  prices: AutoSetupPrices;
  whatsappNumber: string;
  geniusPayEnabled: boolean;
  intlProviders: IntlProvider[];
};

export default function AutoSetupPaywallModal({
  open,
  onClose,
  routerId,
  supportsContainers,
  offer,
  dualWan = false,
  latestStatus,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  routerId: string;
  /** MikHmon demandé : à installer, sans effet sur le prix. */
  supportsContainers: boolean;
  offer: AutoSetupOffer;
  /** Option dual WAN choisie à l'étape 3 : elle majore le tarif imposé côté serveur. */
  dualWan?: boolean;
  /** Statut de la dernière demande pour ce routeur (pending/rejected/…). */
  latestStatus: string | null;
  onSubmitted: () => void;
}) {
  const tr = useTr();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [method, setMethod] = useState<PaymentMethodId>("wave");
  const [phone, setPhone] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [proof, setProof] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ whatsappUrl: string; emailSent: boolean } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  // Soldes de l'org pour le paiement « depuis le solde » (portefeuille / Safecoins).
  const [balances, setBalances] = useState<{ walletFcfa: number; safecoinFcfa: number } | null>(null);
  const [balanceDone, setBalanceDone] = useState<"wallet" | "safecoin" | null>(null);

  useEffect(() => {
    if (!open) return;
    getAutoSetupGateConfigPublic().then((c) => {
      setConfig(c);
      setAmount(String(autoSetupPriceFcfa(c.prices, offer, dualWan)));
    });
  }, [open, offer, dualWan]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getAutoSetupBalancesPublic().then((b) => {
      if (!cancelled) setBalances({ walletFcfa: b.walletFcfa, safecoinFcfa: b.safecoinFcfa });
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Fermeture au clavier (Échap) — attendu d'un dialogue.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const applicable = config ? autoSetupPriceFcfa(config.prices, offer, dualWan) : null;
  const priceLabel = applicable !== null ? formatFcfa(applicable) : null;
  const geniusOn = !!config?.geniusPayEnabled;
  // Sans GeniusPay, le paiement manuel EST le parcours principal : toujours ouvert.
  const manualExpanded = manualOpen || (!!config && !geniusOn);
  // Estimation d'affichage : le coût Safecoin réel inclut les frais de service,
  // donc le serveur revérifie le solde avant de débiter.
  const canPayFromBalance = Boolean(
    balances &&
      applicable !== null &&
      (balances.walletFcfa >= applicable || balances.safecoinFcfa >= applicable),
  );

  function submit() {
    setError(null);
    const amountFcfa = Number(amount);
    if (!Number.isInteger(amountFcfa) || amountFcfa <= 0) {
      setError(tr("Indiquez le montant payé (XOF)."));
      return;
    }
    const fd = new FormData();
    fd.set("routerId", routerId);
    fd.set("supportsContainers", supportsContainers ? "1" : "0");
    fd.set("offer", offer);
    fd.set("dualWan", dualWan ? "1" : "0");
    fd.set("shownFcfa", String(applicable));
    fd.set("amountFcfa", String(amountFcfa));
    fd.set("paymentMethod", method);
    if (proof) fd.set("proof", proof);

    startTransition(async () => {
      await saveSetupDraft(routerId).catch(() => false);
      const res = await submitAutoSetupAuthorizationRequest(fd);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setDone({ whatsappUrl: res.whatsappUrl, emailSent: res.emailSent });
      // Ouvre WhatsApp pré-rempli pour envoyer la preuve à l'admin.
      window.open(res.whatsappUrl, "_blank", "noopener,noreferrer");
      onSubmitted();
    });
  }

  // Paiement en ligne : ouvre la page GeniusPay, Stripe ou Binance Pay. Tarif
  // imposé côté serveur ; l'auto-setup se débloque dès le paiement confirmé.
  function payOnline(provider?: IntlProvider) {
    setError(null);
    const fd = new FormData();
    fd.set("routerId", routerId);
    fd.set("supportsContainers", supportsContainers ? "1" : "0");
    fd.set("offer", offer);
    fd.set("dualWan", dualWan ? "1" : "0");
    fd.set("shownFcfa", String(applicable));
    if (provider) fd.set("provider", provider);
    else if (phone.trim()) fd.set("phone", phone.trim());
    startTransition(async () => {
      await saveSetupDraft(routerId).catch(() => false);
      const res = await startAutoSetupPayment(fd);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      window.location.href = res.paymentUrl;
    });
  }

  // Paiement depuis le solde : débite le portefeuille XOF en priorité, sinon
  // les Safecoins, et autorise l'auto-setup immédiatement (pas de checkout
  // externe, pas de validation admin).
  function payWithBalance() {
    setError(null);
    const fd = new FormData();
    fd.set("routerId", routerId);
    fd.set("supportsContainers", supportsContainers ? "1" : "0");
    fd.set("offer", offer);
    fd.set("dualWan", dualWan ? "1" : "0");
    fd.set("shownFcfa", String(applicable));
    startTransition(async () => {
      await saveSetupDraft(routerId).catch(() => false);
      const res = await payAutoSetupFromBalance(fd);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setBalanceDone(res.source);
      onSubmitted();
    });
  }

  return (
    // Ancré EN HAUT (items-start) et non centré : quand le contenu change de
    // hauteur (chargement du prix, ouverture du paiement manuel, écran de
    // succès), la boîte grandit vers le bas sans se re-centrer — plus de saut
    // vertical. Le fond défile si le contenu dépasse (pas de scroll imbriqué).
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-[7vh]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-paper p-6 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <Lock className="h-4.5 w-4.5 text-brand-deep" aria-hidden="true" />
          <h2 id="paywall-title" className="text-sm font-semibold text-ink">
            {tr("Débloquer l'auto-setup")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Fermer")}
            className="ml-auto -mr-1 rounded-lg p-1 text-ink-soft hover:bg-clay"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {done ? (
          <div className="mt-5">
            <div className="flex items-start gap-2 rounded-lg bg-ok-soft p-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" aria-hidden="true" />
              <div className="text-sm text-ok">
                <p className="font-medium">{tr("Demande envoyée")}</p>
                <p className="mt-1">
                  {tr("Votre configuration est enregistrée. Dès l'accord de l'administrateur, l'installation démarre toute seule : vous pouvez fermer cette page, il n'y a rien à recommencer. Envoyez votre preuve de paiement via WhatsApp si la fenêtre ne s'est pas ouverte.")}
                  {done.emailSent ? tr(" Un email a aussi été envoyé à l'admin.") : ""}
                </p>
                <a
                  href={done.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-deep px-3 py-1.5 text-xs font-medium text-white"
                >
                  {tr("Ouvrir WhatsApp ")}<ExternalLink className="h-3.5 w-3.5" />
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
        ) : balanceDone ? (
          <div className="mt-5">
            <div className="flex items-start gap-2 rounded-lg bg-ok-soft p-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" aria-hidden="true" />
              <div className="text-sm text-ok">
                <p className="font-medium">{tr("Configuration débloquée !")}</p>
                <p className="mt-1">
                  {tr("Payé avec")}{" "}
                  {balanceDone === "wallet" ? tr("votre portefeuille (XOF)") : tr("vos Safecoins")}{tr(". L'installation démarre toute seule.")}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={onClose}
                className="rounded-lg bg-brand-deep px-4 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                {tr("Fermer")}
              </button>
            </div>
          </div>
        ) : (
          <>
            {latestStatus === "pending" && (
              <p className="mt-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                {tr("Une demande est déjà ")}<strong>{tr("en attente de validation")}</strong>{tr(" pour ce routeur.")}
              </p>
            )}
            {latestStatus === "rejected" && (
              <p className="mt-4 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
                {tr("Votre dernière demande a été ")}<strong>{tr("refusée")}</strong>{tr(". Vérifiez le paiement puis réessayez.")}
              </p>
            )}

            {/* Montant unique, mis en avant — celui de l'offre choisie. */}
            <div className="mt-5 text-center">
              <p className="text-xs text-ink-soft">
                {tr(offerLabel(offer, supportsContainers))}{tr(" · paiement unique")}
                {dualWan && config
                  ? tr(" · partage de charge +{0}", [formatFcfa(config.prices.dualWanFcfa)])
                  : ""}
              </p>
              {priceLabel ? (
                <p className="mt-1 text-3xl font-bold tracking-tight text-ink">{priceLabel}</p>
              ) : (
                <div className="mx-auto mt-2 h-8 w-32 animate-pulse rounded-lg bg-clay" aria-hidden="true" />
              )}
            </div>

            {geniusOn && (
              <>
                <label className="mt-5 block">
                  <span className="text-xs font-medium text-ink-soft">
                    {tr("Numéro de téléphone (mobile money)")}
                  </span>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ex. +225 07 00 00 00 00"
                    className="mt-1 w-full rounded-lg border border-line-soft px-3 py-2 text-sm"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => payOnline()}
                  disabled={pending || applicable === null}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-deep px-4 py-3 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {pending ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  ) : (
                    <CreditCard className="h-4.5 w-4.5" />
                  )}
                  {tr("Payer ")}{priceLabel ?? ""}
                </button>

                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-xs text-ink-soft">{tr("via GeniusPay ·")}</span>
                  {PAYMENT_METHODS.map((m) => (
                    <span
                      key={m.id}
                      className="rounded-full bg-clay px-2 py-0.5 text-xs font-medium text-ink"
                    >
                      {tr(m.label)}
                    </span>
                  ))}
                </div>

                <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-ok">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {tr("Paiement sécurisé · l'auto-setup se débloque automatiquement dès confirmation.")}
                </p>
              </>
            )}

            <IntlPayButtons
              providers={config?.intlProviders ?? []}
              amountFcfa={applicable}
              disabled={pending || applicable === null}
              onPay={payOnline}
            />

            {/* Paiement depuis le solde — même offre que l'accès distant :
                portefeuille XOF en priorité, sinon Safecoins. */}
            {balances && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={payWithBalance}
                  disabled={pending || !canPayFromBalance || applicable === null}
                  className="btn btn-md btn-outline inline-flex w-full items-center justify-center gap-2 text-brand-deep"
                >
                  {pending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4" />
                  )}
                  {tr("Payer avec mon solde ")}{priceLabel ?? ""}
                </button>
                <p className="mt-1.5 text-xs text-ink-soft">
                  {tr("Portefeuille : ")}{formatFcfa(balances.walletFcfa)}{tr(" · Safecoins : ≈")}{" "}
                  {formatFcfa(balances.safecoinFcfa)}.{" "}
                  {canPayFromBalance
                    ? tr("Débité immédiatement (portefeuille en priorité), l’auto-setup se débloque aussitôt.")
                    : tr("Solde insuffisant — rechargez, ou payez en ligne / manuellement.")}
                </p>
              </div>
            )}

            {/* Paiement manuel : replié en secondaire quand GeniusPay est actif ;
                parcours principal (déplié) quand il ne l'est pas. */}
            <div className="mt-5 border-t border-line-soft pt-4">
              {geniusOn ? (
                <button
                  type="button"
                  onClick={() => setManualOpen((v) => !v)}
                  aria-expanded={manualExpanded}
                  aria-controls="manual-payment"
                  className="flex w-full items-center justify-center gap-1.5 text-sm text-ink-soft hover:text-ink"
                >
                  {tr("J'ai payé autrement (preuve manuelle)")}
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${manualExpanded ? "rotate-180" : ""}`}
                  />
                </button>
              ) : (
                <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">
                  {tr("Paiement manuel")}
                </p>
              )}

              {manualExpanded && (
                <div id="manual-payment" className="mt-4 space-y-3">
                  {!geniusOn && (
                    <p className="text-sm text-ink-soft">
                      {tr("Effectuez le paiement par mobile money, puis soumettez votre preuve : un administrateur validera l'accès.")}
                    </p>
                  )}
                  <label className="block">
                    <span className="text-xs font-medium text-ink-soft">{tr("Moyen utilisé")}</span>
                    <select
                      value={method}
                      onChange={(e) => setMethod(e.target.value as PaymentMethodId)}
                      className="mt-1 w-full rounded-lg border border-line-soft px-3 py-2 text-sm"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {tr(m.label)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-ink-soft">{tr("Montant payé (XOF)")}</span>
                    <input
                      type="number"
                      min={1}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-line-soft px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-ink-soft">
                      {tr("Preuve de paiement (capture — optionnel, à joindre aussi via WhatsApp)")}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setProof(e.target.files?.[0] ?? null)}
                      className="mt-1 w-full text-sm text-ink-soft file:mr-3 file:rounded-lg file:border-0 file:bg-clay file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
                    />
                  </label>
                  <button
                    onClick={submit}
                    disabled={pending || !config}
                    className="btn btn-md btn-outline inline-flex w-full items-center justify-center gap-2"
                  >
                    {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                    {tr("J'ai payé — envoyer la demande")}
                  </button>
                </div>
              )}
            </div>

            {error && (
              <p className="mt-4 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">{tr(error)}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
