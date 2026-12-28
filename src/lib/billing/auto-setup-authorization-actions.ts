"use server";

// TEMPORAIRE — server actions de la porte d'autorisation Auto-Setup.
// TODO: Remplacer par système de paiement intégré.

import { put } from "@vercel/blob";
import { Resend } from "resend";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getDb } from "@/lib/db";
import { routers, autoSetupAuthorizations, autoSetupPrices, safecoinSettings } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { createGeniusPayment, isGeniusPayCheckoutEnabled } from "@/lib/payment-gateways/geniuspay";
import { getUserGeniusCustomer } from "@/lib/payment-gateways/customer";
import { createIntlCheckout, enabledIntlProviders } from "@/lib/payment-gateways/international";
import { isIntlProvider, type IntlProvider } from "./international-providers";
import { getWalletBalanceCents } from "@/lib/wallet/balance";
import { getSafecoinBalance } from "@/lib/safecoin/ledger";
import { autoSetupChargeScCents, chargeAutoSetup } from "@/lib/safecoin/service-charges";
import { scCentsToFcfa } from "@/lib/safecoin/pricing";
import { DEFAULT_SC_RATE_FCFA } from "@/lib/safecoin/constants";
import { getAppUrl } from "@/lib/net/app-url";
import { pickBalanceSource } from "./balance-source";
import { attachSetup } from "./auto-setup-launch";
import {
  autoSetupPriceFcfa,
  buildWhatsappLink,
  formatFcfa,
  getAutoSetupGateConfig,
  isAutoSetupOffer,
  isPaymentMethod,
  MAX_PRICE_FCFA,
  MIN_PRICE_FCFA,
  offerLabel,
  PAYMENT_METHODS,
  type AutoSetupOffer,
  type AutoSetupPrices,
} from "./auto-setup-gate-config";
import { getAutoSetupPrices } from "./auto-setup-prices";
import { availablePortalGateways } from "@/lib/portal/router-gateway";
import {
  createAuthorizationRequest,
  decideAuthorization,
  getAutoSetupGateStatusForRouter,
  createPendingAutoSetupPayment,
  attachAutoSetupPaymentReference,
  createApprovedAutoSetupAuthorization,
  markAutoSetupAuthorizationRejected,
  findUsableAuthorization,
  installSoon,
} from "./auto-setup-authorization-service";

/**
 * Offre et tarif d'une demande. Le navigateur renvoie le prix qu'il a AFFICHÉ :
 * s'il a changé entre-temps, on refuse au lieu de débiter un autre montant.
 */
async function readOffer(formData: FormData): Promise<
  { offer: AutoSetupOffer; dualWan: boolean; priceFcfa: number; dualWanFcfa: number } | { error: string }
> {
  const offer = formData.get("offer");
  if (!isAutoSetupOffer(offer)) return { error: "Choisissez votre offre." };
  const dualWan = String(formData.get("dualWan") ?? "") === "1";
  const prices = await getAutoSetupPrices();
  const priceFcfa = autoSetupPriceFcfa(prices, offer, dualWan);
  if (Number(formData.get("shownFcfa")) !== priceFcfa) {
    return { error: "Le tarif vient de changer. Fermez cette fenêtre, vérifiez le nouveau prix puis validez de nouveau." };
  }
  return { offer, dualWan, priceFcfa, dualWanFcfa: prices.dualWanFcfa };
}

const MAX_PROOF_BYTES = 5 * 1024 * 1024; // 5 Mo

/**
 * Soumet une demande d'autorisation : téléverse la preuve, enregistre la
 * demande, prévient l'admin par email (best-effort) et renvoie un lien
 * WhatsApp pré-rempli. Accessible à tout utilisateur connecté.
 */
export async function submitAutoSetupAuthorizationRequest(formData: FormData): Promise<
  | { success: true; requestId: string; whatsappUrl: string; emailSent: boolean; proofUploaded: boolean }
  | { error: string }
> {
  const session = await getSession();
  if (!session) return { error: "Non authentifié." };

  const routerId = String(formData.get("routerId") ?? "");
  const supportsContainers = String(formData.get("supportsContainers") ?? "") === "1";
  const amountFcfa = Number(formData.get("amountFcfa"));
  const paymentMethod = String(formData.get("paymentMethod") ?? "");
  const proof = formData.get("proof");

  if (!routerId) return { error: "Routeur manquant." };
  if (!isPaymentMethod(paymentMethod)) return { error: "Moyen de paiement invalide." };
  if (!Number.isInteger(amountFcfa) || amountFcfa <= 0) {
    return { error: "Montant invalide." };
  }

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, name: routers.name, orgId: routers.orgId })
    .from(routers)
    .where(and(eq(routers.id, routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router) return { error: "Routeur introuvable." };

  const chosen = await readOffer(formData);
  if ("error" in chosen) return chosen;
  const { offer, dualWan, priceFcfa } = chosen;
  const config = getAutoSetupGateConfig();

  // Preuve de paiement (optionnelle si le stockage n'est pas configuré — la
  // preuve part aussi par WhatsApp, donc on ne bloque pas la demande).
  let proofUrl: string | null = null;
  let proofUploaded = false;
  if (proof instanceof File && proof.size > 0) {
    if (proof.size > MAX_PROOF_BYTES) {
      return { error: "La capture dépasse 5 Mo." };
    }
    try {
      const ext = proof.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
      const blob = await put(`auto-setup-proofs/${routerId}-${Date.now()}.${ext}`, proof, {
        access: "public",
        addRandomSuffix: true,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      proofUrl = blob.url;
      proofUploaded = true;
    } catch {
      // Stockage indisponible : on continue sans preuve stockée.
      proofUrl = null;
    }
  }

  const request = await createAuthorizationRequest({
    orgId: session.orgId,
    userId: session.userId,
    requesterEmail: session.email,
    requesterName: session.name,
    routerId: router.id,
    routerName: router.name,
    supportsContainers,
    offer,
    dualWan,
    priceFcfa,
    amountFcfa,
    paymentMethod,
    proofUrl,
  });
  await attachSetup(request.id, router.id);

  const methodLabel = PAYMENT_METHODS.find((m) => m.id === paymentMethod)?.label ?? paymentMethod;
  const lines = [
    "*Demande d'autorisation Auto-Setup — SafeLinkHub*",
    `Utilisateur : ${session.name} (${session.email})`,
    `Routeur : ${router.name}`,
    `Offre : ${offerLabel(offer, supportsContainers)}`,
    `Partage de charge : ${dualWan ? `oui (+${formatFcfa(chosen.dualWanFcfa)})` : "non"}`,
    `Tarif attendu : ${formatFcfa(priceFcfa)}`,
    `Montant payé : ${formatFcfa(amountFcfa)}`,
    `Moyen : ${methodLabel}`,
    proofUrl ? `Preuve : ${proofUrl}` : "Preuve : (jointe dans ce chat WhatsApp)",
    `Réf : ${request.id}`,
  ];
  const whatsappUrl = buildWhatsappLink(config.whatsappNumber, lines.join("\n"));

  // Email d'autorisation à l'admin (best-effort — ne bloque pas la demande).
  const emailSent = await sendAdminEmail(config.adminEmail, lines, proofUrl).catch(() => false);

  revalidatePath("/admin/authorizations");
  return { success: true, requestId: request.id, whatsappUrl, emailSent, proofUploaded };
}

async function sendAdminEmail(
  adminEmail: string | null,
  lines: string[],
  proofUrl: string | null,
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !adminEmail) return false;
  const from = process.env.RESEND_FROM || "SafeLinkHub <onboarding@resend.dev>";
  const resend = new Resend(apiKey);
  const html = `<h2>Demande d'autorisation Auto-Setup</h2><ul>${lines
    .slice(1)
    .map((l) => `<li>${l}</li>`)
    .join("")}</ul>${proofUrl ? `<p><a href="${proofUrl}">Voir la preuve de paiement</a></p>` : ""}`;
  const { error } = await resend.emails.send({
    from,
    to: adminEmail,
    subject: "SafeLinkHub — Nouvelle demande d'autorisation Auto-Setup",
    html,
  });
  return !error;
}

/** Valide/refuse une demande. Superadmin uniquement. */
export async function decideAutoSetupAuthorization(
  id: string,
  decision: "approved" | "rejected",
  note?: string,
): Promise<{ success: true } | { error: string }> {
  const session = await getSession();
  if (!isSuperAdmin(session?.role)) return { error: "Réservé au superadmin." };
  const row = await decideAuthorization(id, decision, session!.userId, note);
  if (!row) return { error: "Demande introuvable ou déjà traitée." };
  revalidatePath("/admin/authorizations");
  revalidatePath("/admin/settings/router-setup");
  return { success: true };
}

/** Config publique (tarifs + WhatsApp) pour le modal — jamais l'email admin. */
export async function getAutoSetupGateConfigPublic(): Promise<{
  prices: AutoSetupPrices;
  /** Un moyen de paiement est actif : le portail peut encaisser. null = inconnu. */
  portalPayments: boolean | null;
  whatsappNumber: string;
  geniusPayEnabled: boolean;
  intlProviders: IntlProvider[];
}> {
  const session = await getSession();
  const [prices, gateways] = await Promise.all([
    getAutoSetupPrices(),
    session ? availablePortalGateways(session.orgId).catch(() => null) : null,
  ]);
  return {
    prices,
    portalPayments: gateways && gateways.size > 0,
    whatsappNumber: getAutoSetupGateConfig().whatsappNumber,
    geniusPayEnabled: isGeniusPayCheckoutEnabled(),
    intlProviders: enabledIntlProviders(),
  };
}

/**
 * Démarre un paiement en ligne pour débloquer l'Auto-Setup (org → plateforme) :
 * GeniusPay, ou Stripe / Binance Pay si `provider` est fourni.
 * Le tarif est imposé côté serveur selon l'offre ; le webhook
 * payment.success approuve ensuite la demande, après quoi l'auto-setup passe la
 * porte (et la consomme).
 */
export async function startAutoSetupPayment(formData: FormData): Promise<
  { paymentUrl: string } | { error: string }
> {
  const session = await requireCapability("billing");
  if (!session) return { error: "Non authentifié." };

  const routerId = String(formData.get("routerId") ?? "");
  const supportsContainers = String(formData.get("supportsContainers") ?? "") === "1";
  // Numéro saisi au paiement : prime sur celui du profil (souvent absent) pour
  // que GeniusPay reçoive un téléphone sur chaque transaction auto-setup.
  const phoneInput = String(formData.get("phone") ?? "").trim();
  if (!routerId) return { error: "Routeur manquant." };
  const requested = String(formData.get("provider") ?? "");
  const intl = isIntlProvider(requested) ? requested : null;
  if (intl ? !enabledIntlProviders().includes(intl) : !isGeniusPayCheckoutEnabled()) {
    return { error: "Le paiement en ligne n'est pas encore disponible. Utilisez le paiement manuel." };
  }

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, name: routers.name, orgId: routers.orgId })
    .from(routers)
    .where(and(eq(routers.id, routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router) return { error: "Routeur introuvable." };

  const chosen = await readOffer(formData);
  if ("error" in chosen) return chosen;
  const { offer, dualWan, priceFcfa: amountFcfa } = chosen;

  const row = await createPendingAutoSetupPayment({
    orgId: session.orgId,
    userId: session.userId,
    requesterEmail: session.email,
    requesterName: session.name,
    routerId: router.id,
    routerName: router.name,
    supportsContainers,
    offer,
    dualWan,
    priceFcfa: amountFcfa,
    amountFcfa,
  }, intl ?? "geniuspay");
  // Avant d'ouvrir le paiement : le webhook peut arriver avant le retour du client.
  await attachSetup(row.id, router.id);

  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "";
  const proto = hdrs.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = host ? `${proto}://${host}` : "";
  // Retour APRÈS paiement : on ramène l'admin sur le wizard du BON routeur, à
  // l'étape 4 (Installation) — un écran dédié qui restaure la configuration
  // saisie depuis sessionStorage et LANCE l'auto-setup tout seul, sans exiger
  // un second clic sur « Lancer ». L'étape 3 (formulaire) reste accessible en
  // retrait si le paiement a échoué ou si l'instantané est absent.
  const returnUrl = origin
    ? `${origin}/admin/settings/router-setup?router=${router.id}&etape=4`
    : undefined;

  const description = `Auto-Setup ${offerLabel(offer, supportsContainers)}${dualWan ? " + partage de charge" : ""} — ${router.name ?? "routeur"}`;
  const payment = intl
    ? await createIntlCheckout(intl, {
        id: row.id,
        amountFcfa,
        description,
        email: session.email,
        origin: origin || getAppUrl(),
        routerId: router.id,
        cancelUrl: returnUrl ?? getAppUrl(),
      })
    : await createGeniusPayment({
        amountFcfa,
        description,
        customer: { ...(await getUserGeniusCustomer(session.userId)), ...(phoneInput ? { phone: phoneInput } : {}) },
        metadata: {
          kind: "auto_setup",
          authorizationId: row.id,
          orgId: session.orgId,
          routerId: router.id,
        },
        successUrl: returnUrl,
        errorUrl: returnUrl,
      });

  if (!payment.ok) {
    await db
      .update(autoSetupAuthorizations)
      .set({ status: "rejected", adminNote: `Échec ouverture paiement : ${payment.error}` })
      .where(eq(autoSetupAuthorizations.id, row.id));
    return { error: payment.error };
  }

  await attachAutoSetupPaymentReference(row.id, payment.reference);
  return { paymentUrl: payment.paymentUrl };
}

/**
 * Soldes de l'org pour le paiement « depuis le solde » du paywall Auto-Setup.
 * Le montant Safecoin est converti en XOF au taux courant, uniquement pour
 * l'affichage — le débit, lui, se fait en SC (frais de service inclus).
 */
export async function getAutoSetupBalancesPublic(): Promise<{
  walletFcfa: number;
  safecoinScCents: number;
  safecoinFcfa: number;
}> {
  const session = await getSession();
  if (!session) return { walletFcfa: 0, safecoinScCents: 0, safecoinFcfa: 0 };
  const [settings] = await getDb()
    .select({ rate: safecoinSettings.rateFcfaPerSc })
    .from(safecoinSettings)
    .limit(1);
  const rate = settings?.rate ?? DEFAULT_SC_RATE_FCFA;
  const [walletFcfa, safecoinScCents] = await Promise.all([
    getWalletBalanceCents(session.orgId),
    getSafecoinBalance(session.orgId),
  ]);
  return { walletFcfa, safecoinScCents, safecoinFcfa: scCentsToFcfa(safecoinScCents, rate) };
}

/**
 * Paie l'Auto-Setup DEPUIS LE SOLDE : débite le portefeuille XOF en priorité,
 * sinon les Safecoins, puis crée une autorisation DÉJÀ APPROUVÉE — l'assistant
 * passe la porte immédiatement, sans checkout externe ni validation admin.
 * Même contrat que payRemoteAccessFromBalance, pour que les deux parcours
 * payants du produit se comportent pareil.
 *
 * Le tarif est imposé côté serveur (le client n'envoie que le routeur et sa
 * capacité container). Aucun double débit possible : une fois l'autorisation
 * approuvée, evaluateAutoSetupGate renvoie "authorized" et provisionHotspotStack
 * met billableCents à null — le prélèvement d'exécution est court-circuité.
 */
export async function payAutoSetupFromBalance(formData: FormData): Promise<
  { success: true; source: "wallet" | "safecoin" } | { error: string }
> {
  const session = await requireCapability("billing");
  if (!session) return { error: "Non authentifié." };

  const routerId = String(formData.get("routerId") ?? "");
  const supportsContainers = String(formData.get("supportsContainers") ?? "") === "1";
  if (!routerId) return { error: "Routeur manquant." };

  const db = getDb();
  const [router] = await db
    .select({ id: routers.id, name: routers.name, orgId: routers.orgId })
    .from(routers)
    .where(and(eq(routers.id, routerId), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .limit(1);
  if (!router) return { error: "Routeur introuvable." };

  // Déjà payé et pas encore consommé : ne pas débiter une seconde fois. Le
  // débit Safecoin est idempotent par routeur (clé `auto-setup:<routerId>`),
  // mais rien n'empêcherait un second débit du PORTEFEUILLE sans ce garde-fou.
  const existing = await findUsableAuthorization(router.id, session.userId);
  if (existing) {
    return { error: "Cette configuration est déjà payée — relancez simplement l'auto-setup." };
  }

  const chosen = await readOffer(formData);
  if ("error" in chosen) return chosen;
  const { offer, dualWan, priceFcfa: amountFcfa } = chosen;
  const optionFcfa = dualWan ? chosen.dualWanFcfa : 0;
  const scCost = await autoSetupChargeScCents({ offer, optionFcfa });
  const [walletBal, scBal] = await Promise.all([
    getWalletBalanceCents(session.orgId),
    getSafecoinBalance(session.orgId),
  ]);

  const source = pickBalanceSource({
    walletFcfa: walletBal,
    amountFcfa,
    safecoinScCents: scBal,
    requiredScCents: scCost,
  });
  if (!source) {
    return { error: "Solde insuffisant (portefeuille et Safecoins) pour cette configuration." };
  }

  let auth;
  try {
    auth = await createApprovedAutoSetupAuthorization({
    orgId: session.orgId,
    userId: session.userId,
    requesterEmail: session.email,
    requesterName: session.name,
    routerId: router.id,
    routerName: router.name,
    supportsContainers,
    offer,
    dualWan,
    priceFcfa: amountFcfa,
    amountFcfa,
    paymentMethod: source,
    adminNote: source === "wallet" ? "Payé avec le portefeuille (XOF)" : "Payé avec les Safecoins",
  });
  } catch {
    return { error: "Paiement portefeuille refusé. Actualisez votre solde puis réessayez." };
  }

  if (source === "safecoin") {
    const debit = await chargeAutoSetup({
      orgId: session.orgId,
      userId: session.userId,
      routerId: router.id,
      offer,
      optionFcfa,
    });
    if ("error" in debit) {
      await markAutoSetupAuthorizationRejected(
        auth.id,
        "Débit Safecoin refusé (solde insuffisant).",
      );
      return { error: "Solde Safecoin insuffisant." };
    }
  }
  // Débit confirmé : l'installation part, page ouverte ou non.
  if (await attachSetup(auth.id, router.id)) installSoon({ ...auth, setupRequest: "attached" });

  revalidatePath("/admin/settings/router-setup");
  revalidatePath("/admin/authorizations");
  return { success: true, source };
}

/** État de la porte pour un routeur (UI). */
export async function getAutoSetupGateStatus(routerId: string): Promise<{
  superadmin: boolean;
  authorized: boolean;
  paidOffer: AutoSetupOffer | null;
  latestStatus: string | null;
}> {
  const session = await getSession();
  const status = await getAutoSetupGateStatusForRouter(session, routerId);
  return {
    superadmin: status.superadmin,
    authorized: status.authorized,
    paidOffer: status.paidOffer,
    latestStatus: status.latest?.status ?? null,
  };
}

/** Modifie les tarifs des offres. Super-admin uniquement ; ne touche pas aux demandes déjà faites. */
export async function updateAutoSetupPrices(prices: AutoSetupPrices): Promise<{ success: true } | { error: string }> {
  const session = await getSession();
  if (!session || !isSuperAdmin(session.role)) return { error: "Réservé au superadmin." };
  const set = {
    mobileMoneyFcfa: Number(prices?.mobileMoneyFcfa),
    simpleFcfa: Number(prices?.simpleFcfa),
    dualWanFcfa: Number(prices?.dualWanFcfa),
  };
  if (!Object.values(set).every((n) => Number.isInteger(n) && n >= MIN_PRICE_FCFA && n <= MAX_PRICE_FCFA)) {
    return { error: `Chaque prix doit être un nombre entier entre ${formatFcfa(MIN_PRICE_FCFA)} et ${formatFcfa(MAX_PRICE_FCFA)}.` };
  }
  const row = { ...set, updatedBy: session.userId, updatedAt: new Date() };
  await getDb().insert(autoSetupPrices).values({ id: 1, ...row }).onConflictDoUpdate({ target: autoSetupPrices.id, set: row });
  // Les tarifs sont aussi affichés sur le site public.
  revalidatePath("/", "layout");
  return { success: true };
}
