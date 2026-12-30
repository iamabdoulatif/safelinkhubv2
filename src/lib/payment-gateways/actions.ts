"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { getSession, requireCapability } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/mikrotik/crypto";
import { getOrgGeniusCreds, getOrgGeniusBalance, ensureOrgWebhook, forgetOrgWebhook, type GeniusBalance } from "./geniuspay-org";
import { PROVIDERS, type Provider } from "./providers";
import { PAYOUT_KEY_RE } from "./geniuspay-payout";
import { getOrgGeniusV4Key, getV4Balance, type V4Balance } from "./geniuspay-v4";

export async function listPaymentGateways() {
  const session = await getSession();
  if (!session) return [];

  const db = getDb();
  const rows = await db
    .select()
    .from(paymentGateways)
    .where(eq(paymentGateways.orgId, session.orgId));

  return rows.map((r) => ({
    id: r.id,
    provider: r.provider,
    merchantId: r.merchantId,
    enabled: r.enabled,
    hasApiKey: Boolean(r.apiKeyEncrypted),
    hasApiKeyV4: Boolean(r.apiKeyV4Encrypted),
    hasWebhookSecretV4: Boolean(r.webhookSecretV4Encrypted),
    hasPayoutKey: Boolean(r.payoutKeyEncrypted),
    salesToPayoutWallet: r.salesToPayoutWallet,
  }));
}

export async function savePaymentGateway(_prevState: unknown, formData: FormData) {
  // Changer les clés marchandes = détourner les encaissements : admin seulement.
  const session = await requireCapability("settings");
  if (!session) return { error: "Réservé aux administrateurs de l'organisation." };

  const provider = String(formData.get("provider") ?? "");
  if (!PROVIDERS.includes(provider as Provider)) {
    return { error: "Passerelle invalide." };
  }

  const merchantId = String(formData.get("merchantId") ?? "").trim();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const enabled = formData.get("enabled") === "on";

  // SebPay : deux clés faciles à inverser ; une clé de test « encaisserait » sans argent.
  if (provider === "sebpay") {
    if (merchantId && !/^pk_live_\S+$/.test(merchantId)) return { error: "Clé publique invalide : elle commence par pk_live_." };
    if (apiKey && !/^sk_live_\S+$/.test(apiKey)) return { error: "Clé secrète invalide : elle commence par sk_live_." };
  }

  if (provider === "feexpay" && apiKey.startsWith("test_key_")) {
    return { error: "Clé de test FeexPay refusée : utilisez la clé de production (fp_…)." };
  }

  // PayDunya : clé privée (apiKey), clé principale (apiKeyV4), token (webhookSecretV4).
  const paydunya = provider === "paydunya";
  if (paydunya && apiKey && !/^live_private_\S+$/.test(apiKey)) {
    return { error: "Clé privée invalide : elle commence par live_private_ (clé de production PayDunya)." };
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(paymentGateways)
    .where(
      and(
        eq(paymentGateways.orgId, session.orgId),
        eq(paymentGateways.provider, provider),
      ),
    )
    .limit(1);

  const apiKeyEncrypted = apiKey ? encryptSecret(apiKey) : existing?.apiKeyEncrypted ?? null;
  // Clé GeniusPay v4 (facultative) : vide = conserver ; « - » = effacer (retour
  // au parcours v1 pour Orange/MTN/Moov).
  const apiKeyV4 = provider === "genius_pay" || paydunya ? String(formData.get("apiKeyV4") ?? "").trim() : "";
  if (provider === "genius_pay" && apiKeyV4 && apiKeyV4 !== "-" && !/^sk_(live|sandbox|test)_\S+$/.test(apiKeyV4)) {
    return { error: "Clé v4 invalide : elle commence par sk_live_ (ou sk_sandbox_)." };
  }
  const apiKeyV4Encrypted =
    apiKeyV4 === "-" ? null : apiKeyV4 ? encryptSecret(apiKeyV4) : existing?.apiKeyV4Encrypted ?? null;
  // Secret du webhook v4 (whsec_…), même convention.
  const webhookV4 = provider === "genius_pay" || provider === "feexpay" || paydunya ? String(formData.get("webhookSecretV4") ?? "").trim() : "";
  if (paydunya && [apiKeyV4, webhookV4].some((k) => /^(live|test)_/.test(k))) {
    return { error: "Clé principale ou token PayDunya invalide : vous avez collé une clé privée ou publique." };
  }
  if (provider === "feexpay" && webhookV4 && webhookV4 !== "-" && !/^fxp_whsec_\S+$/.test(webhookV4)) {
    return { error: "Secret webhook invalide : il commence par fxp_whsec_." };
  }
  if (provider === "genius_pay" && webhookV4 && webhookV4 !== "-" && !/^whsec_\S+$/.test(webhookV4)) {
    return { error: "Secret webhook v4 invalide : il commence par whsec_." };
  }
  const webhookSecretV4Encrypted =
    webhookV4 === "-"
      ? null
      : webhookV4
        ? encryptSecret(webhookV4)
        : existing?.webhookSecretV4Encrypted ?? null;
  // Clé de retrait (GeniusPay : pk_payout_… ; autres : clé à scope payout,
  // facultative — à défaut la clé API sert), même convention.
  const payoutKey = String(formData.get("payoutKey") ?? "").trim();
  if (provider === "genius_pay" && payoutKey && payoutKey !== "-" && !PAYOUT_KEY_RE.test(payoutKey)) {
    return { error: "Clé payout invalide : elle commence par pk_payout_ (GeniusPay → Payout)." };
  }
  const payoutKeyEncrypted =
    payoutKey === "-" ? null : payoutKey ? encryptSecret(payoutKey) : existing?.payoutKeyEncrypted ?? null;
  // Opt-in : ventes portail v4 versées au wallet payout (case cochée = "on").
  const salesToPayoutWallet =
    provider === "genius_pay" ? formData.get("salesToPayoutWallet") === "on" : existing?.salesToPayoutWallet ?? false;
  // Un changement de compte/clés rend le secret du webhook précédent invalide.
  // On l'efface pour qu'ensureOrgWebhook crée un endpoint signé sur le nouveau
  // compte, sans jamais accepter une signature d'un ancien marchand.
  const geniusCredentialsChanged =
    provider === "genius_pay" &&
    (Boolean(apiKey) || (merchantId.length > 0 && merchantId !== (existing?.merchantId ?? "")));

  if (existing) {
    await db
      .update(paymentGateways)
      .set({
        merchantId: merchantId || null,
        apiKeyEncrypted,
        apiKeyV4Encrypted,
        webhookSecretV4Encrypted,
        payoutKeyEncrypted,
        salesToPayoutWallet,
        enabled,
        ...(geniusCredentialsChanged ? { webhookId: null, webhookSecretEncrypted: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(paymentGateways.id, existing.id));
  } else {
    await db.insert(paymentGateways).values({
      orgId: session.orgId,
      provider,
      merchantId: merchantId || null,
      apiKeyEncrypted,
      apiKeyV4Encrypted,
      webhookSecretV4Encrypted,
      payoutKeyEncrypted,
      salesToPayoutWallet,
      enabled,
    });
  }

  // GeniusPay actif : enregistre le webhook sur le compte de l'org pour que le
  // portail captif soit notifié des paiements (best-effort — n'échoue pas la
  // sauvegarde ; le portail retombe sur le polling si ça rate). Si les clés ont
  // changé, le secret précédent vient d'être supprimé afin de créer un webhook
  // signé propre au nouveau compte.
  if (provider === "genius_pay" && enabled) {
    forgetOrgWebhook(session.orgId);
    const creds = await getOrgGeniusCreds(session.orgId);
    if (creds) await ensureOrgWebhook(creds, session.orgId);
  }

  revalidatePath("/admin/settings/payment-gateways");
  return { success: true };
}

export type GeniusBalanceView =
  | { ok: true; source: "v4"; balance: V4Balance; syncedAt: string }
  | { ok: true; source: "v1"; balance: GeniusBalance; syncedAt: string }
  | { ok: false; error: string };

/**
 * Solde GeniusPay de l'organisation, lu EN DIRECT chez GeniusPay à chaque
 * affichage (lecture seule, aucun mouvement d'argent). Clé v4 présente → solde
 * de l'application dash.geniuspay.ci (celle qui encaisse et paie) ; sinon solde
 * du compte v1. null si GeniusPay n'est pas activé.
 */
export async function getGeniusPayBalance(): Promise<GeniusBalanceView | null> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Non authentifié." };
  const syncedAt = new Date().toISOString();
  const v4Key = await getOrgGeniusV4Key(session.orgId);
  if (v4Key) {
    const r = await getV4Balance(v4Key);
    return r.ok ? { ok: true, source: "v4", balance: r.balance, syncedAt } : r;
  }
  const creds = await getOrgGeniusCreds(session.orgId);
  if (!creds) return null; // pas de compte GeniusPay actif → pas de carte
  const r = await getOrgGeniusBalance(creds);
  return r.ok ? { ok: true, source: "v1", balance: r.balance, syncedAt } : r;
}
