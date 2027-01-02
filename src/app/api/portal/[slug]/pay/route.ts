// Endpoint appelé par la page hébergée /portal/pay (même origine safelinkhub.io)
// quand le client a CHOISI un moyen de paiement. Crée la transaction GeniusPay
// sur le compte de l'org avec ce rail précis et renvoie l'URL de checkout du
// rail (ex. pay.wave.com pour Wave). Séparé de /initiate pour que le CHOIX du
// moyen se fasse sur une page SafeLinkHub fiable (le checkout hébergé GeniusPay
// par défaut ne proposait qu'Orange USSD, injouable sur portail captif iOS).
// Aucune session : c'est le client final. La commande a déjà été créée +
// vérifiée par OTP côté /initiate ; ici on se contente de la faire payer.

import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, packages, portalOrders } from "@/lib/db/schema";
import { corsJson, corsPreflight } from "@/lib/portal/cors";
import { getOrgGeniusCreds, createOrgPayment } from "@/lib/payment-gateways/geniuspay-org";
import { getOrgSaspayCreds, createSaspayCharge, saspayNetwork, saspayOtpRequirement } from "@/lib/payment-gateways/saspay";
import { SEBPAY_OTP, createSebpayCharge, getOrgSebpayCreds, sebpayOperator } from "@/lib/payment-gateways/sebpay";
import { type FeexpayChargeResult, createFeexpayCharge, getOrgFeexpayCreds } from "@/lib/payment-gateways/feexpay";
import { createPaydunyaCharge, getOrgPaydunyaCreds } from "@/lib/payment-gateways/paydunya";
import { preselectPaiementPro, pushPaiementPro, watchPaiementPro } from "@/lib/payment-gateways/paiementpro";
import { availablePortalGateways, operatorGoesToGenius, resolvePortalGateway } from "@/lib/portal/router-gateway";
import {
  V4_PORTAL_METHODS,
  V4_PORTAL_PROVIDERS,
  V4_REFUSED_AUTO_PROVIDERS,
  getOrgGeniusV4Key,
  getOrgSalesToPayout,
  initiateV4Payment,
} from "@/lib/payment-gateways/geniuspay-v4";
import { getOrgDial } from "@/lib/portal/org-dial";
import { toInternational } from "@/lib/portal/otp";
import { countryForIntlPhone } from "@/lib/intl/countries";
import { prewarmPortalVoucherProfile } from "@/lib/portal/fulfill";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { appendPortalTheme, portalThemeFromUnknown } from "@/lib/portal/theme";
import { isAppPayPage } from "@/lib/portal/operator-apps";
import { openPaymentLaneForOrder } from "@/lib/portal/payment-lane-open";

// Routage des rails sur GeniusPay (geniuspay.ci) :
//  • "wave" → rail direct pay.wave.com (lien qr.pay.wave.com côté page).
//  • "orange_money" / "mtn_money" / "moov_money" → payment_method="paiementpro"
//    (passerelle PaiementPro activée sur le compte), opérateur PRÉSÉLECTIONNÉ
//    (lib/payment-gateways/paiementpro.ts). PawaPay abandonné ici le
//    13/10/2026 : « Your pawaPay account has not been configured to make
//    deposits » (DEPOSITS_NOT_ALLOWED) ; les rails directs orange_money /
//    moov_money répondaient « Your IP address is not allowed » (Paystack).
//  • tout le reste (card, hosted) → checkout hébergé geniuspay.ci.
const PAIEMENTPRO_METHODS = new Set(["orange_money", "mtn_money", "moov_money"]);

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://safelinkhub.io").replace(/\/+$/, "");
}

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return corsJson({ error: "Corps JSON invalide." }, { status: 400 });
  }

  // Bascule automatique vers l'autre agrégateur : même commande, même corps.
  const retry = (extra: Record<string, unknown>): Promise<Response> =>
    POST(
      new Request(request.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, ...extra }),
      }),
      { params: Promise.resolve({ slug }) },
    );

  const orderId = String(body.orderId ?? "").trim();
  const methodRaw = String(body.method ?? "").trim();
  const theme = portalThemeFromUnknown(body.theme);
  if (!orderId) return corsJson({ error: "Commande manquante." }, { status: 400 });

  const limit = await enforcePublicSubmissionRateLimit("portal_payment");
  if (!limit.allowed) return corsJson({ error: limit.error }, { status: 429 });

  const db = getDb();
  const [org] = await db
    .select({ id: organizations.id, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!org) return corsJson({ error: "Organisation inconnue." }, { status: 404 });

  // Commande + nom du forfait (pour la description GeniusPay).
  const [order] = await db
    .select({
      id: portalOrders.id,
      orgId: portalOrders.orgId,
      status: portalOrders.status,
      paymentReference: portalOrders.paymentReference,
      priceCents: portalOrders.priceCents,
      phone: portalOrders.phone,
      mac: portalOrders.mac,
      routerId: portalOrders.routerId,
      packageName: packages.name,
    })
    .from(portalOrders)
    .leftJoin(packages, eq(packages.id, portalOrders.packageId))
    .where(eq(portalOrders.id, orderId))
    .limit(1);
  if (!order || order.orgId !== org.id) {
    return corsJson({ error: "Commande introuvable." }, { status: 404 });
  }
  if (order.status !== "pending" || order.paymentReference) {
    // Déjà en paiement / honorée : rien à recréer (évite les doublons de charge).
    return corsJson({ error: "Cette commande n'est plus payable." }, { status: 409 });
  }

  // Autre numéro pour CE paiement (le numéro de la commande n'est pas celui de
  // l'opérateur choisi) : il remplace celui de la commande, code SMS compris.
  const payPhoneRaw = String(body.payPhone ?? "").trim();
  if (payPhoneRaw) {
    const payPhone = toInternational(payPhoneRaw, (await getOrgDial(org.id)).dialCode);
    if (payPhone.length < 8) return corsJson({ error: "Numéro invalide." }, { status: 400 });
    await db.update(portalOrders).set({ phone: payPhone }).where(eq(portalOrders.id, order.id));
    order.phone = payPhone;
  }

  // ── Chemin SasPay ──────────────────────────────────────────────────────────
  // Passerelle choisie pour la ZONE de la commande (router-gateway.ts) ;
  // automatique = SasPay s'il est activé, sinon GeniusPay.
  // MTN/Moov = push (le client valide sur son téléphone, action "push") ;
  // Orange = code pré-paiement #144*82# EXIGÉ à la création (action "otp" :
  // la page demande le code puis rappelle /pay avec `otp`) ;
  // Wave = redirection (checkout_url) → voie de paiement + redirection.
  const gateway = await resolvePortalGateway(org.id, order.routerId);
  // SasPay n'ouvre AUCUNE app pour Orange/MTN/Moov (pas de deep link : push,
  // ou code #144*82# pour Orange — infaisable depuis la fenêtre Wi-Fi iPhone).
  // En zone SasPay, ces opérateurs passent donc par Genius Pay s'il est actif
  // (lien vers l'app de l'opérateur) ; SasPay garde Wave.
  // viaSaspay : repli après un refus Genius Pay ; otp : code Orange renvoyé à SasPay.
  // viaGenius : repli après un refus SasPay. Chacun ne bascule qu'une fois.
  // En zone SebPay ou FeexPay, le code saisi répond à cette passerelle (sauf repli SasPay déjà engagé).
  const viaSaspay = body.viaSaspay === true || (gateway !== "sebpay" && gateway !== "feexpay" && String(body.otp ?? "").trim() !== "");
  const viaGenius = body.viaGenius === true;
  const available = await availablePortalGateways(org.id);
  const operatorViaGenius =
    viaGenius || (!viaSaspay && operatorGoesToGenius(gateway, methodRaw, available, body.android === true));
  const saspayCreds =
    (gateway === "saspay" || viaSaspay) && !operatorViaGenius ? await getOrgSaspayCreds(org.id) : null;
  if (saspayCreds) {
    if (!saspayNetwork(methodRaw)) {
      return corsJson({ error: "Opérateur non pris en charge." }, { status: 400 });
    }
    const otpReq = saspayOtpRequirement(methodRaw);
    const otp = String(body.otp ?? "").replace(/[^0-9]/g, "");
    if (otpReq && !otp) {
      // Rien n'est créé : on demande d'abord le code au client.
      return corsJson({
        checkoutUrl: null,
        action: { kind: "otp", instructions: otpReq.instructions, dial: otpReq.dial, resubmit: true },
        lane: false,
        smsSent: false,
      });
    }
    if (otpReq && !/^[0-9]{4,8}$/.test(otp)) {
      return corsJson({ error: "Code de paiement invalide." }, { status: 400 });
    }
    const [claim] = await db
      .update(portalOrders)
      .set({ status: "payment_initiating", claimedAt: new Date(), failureReason: null })
      .where(
        and(
          eq(portalOrders.id, order.id),
          eq(portalOrders.orgId, org.id),
          eq(portalOrders.status, "pending"),
          isNull(portalOrders.paymentReference),
        ),
      )
      .returning({ id: portalOrders.id });
    if (!claim) {
      return corsJson({ error: "Cette commande est déjà en cours de paiement." }, { status: 409 });
    }

    void prewarmPortalVoucherProfile(order.id);

    const charge = await createSaspayCharge(saspayCreds, {
      reference: order.id,
      amountFcfa: order.priceCents ?? 0,
      method: methodRaw,
      phone: order.phone,
      description: `Forfait ${order.packageName ?? "WiFi"} — WiFi`,
      ...(otpReq ? { otp } : {}),
      returnUrl: appendPortalTheme(
        `${appUrl()}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}`,
        theme,
      ),
    });
    if (!charge.ok) {
      await db
        .update(portalOrders)
        .set({ status: "pending", claimedAt: null, failureReason: charge.error })
        .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")));
      // SasPay refuse (ex. Wave) → Genius Pay, s'il est actif.
      if (!viaSaspay && available.has("genius_pay")) {
        console.error(JSON.stringify({ level: "warn", msg: "portal saspay refused, switching to genius", orderId: order.id, method: methodRaw, error: charge.error }));
        return retry({ viaGenius: true });
      }
      return corsJson({ error: charge.error }, { status: 422 });
    }
    const [updated] = await db
      .update(portalOrders)
      .set({
        provider: "saspay",
        paymentReference: charge.id,
        status: "pending",
        claimedAt: null,
        failureReason: null,
      })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")))
      .returning({ id: portalOrders.id });
    if (!updated) {
      return corsJson({ error: "Paiement créé mais commande non mise à jour." }, { status: 500 });
    }
    if (charge.checkoutUrl) {
      // Hôte du checkout Wave SasPay non documenté : tracé pour le diagnostic.
      let host = "";
      try { host = new URL(charge.checkoutUrl).hostname; } catch { /* non-URL */ }
      console.log(JSON.stringify({ level: "info", msg: "saspay checkout", method: methodRaw, host }));
    }
    // checkout_url non-vide (Wave/Orange) → le client doit être redirigé : on
    // ouvre la voie de paiement sur le captif. Vide (MTN/Moov push) → la page
    // /portal/pay sonde /status, aucune voie nécessaire.
    const { lane, smsSent } =
      charge.checkoutUrl && body.captive === true
        ? await openPaymentLaneForOrder({ ...order, orgId: org.id, checkoutUrl: charge.checkoutUrl })
        : { lane: false, smsSent: false };
    return corsJson({
      checkoutUrl: charge.checkoutUrl,
      // Sans lien (push MTN/Moov, Orange après code) : la page affiche la
      // consigne « validez sur votre téléphone » au lieu d'une erreur.
      action: charge.checkoutUrl ? null : { kind: "push" },
      lane,
      smsSent,
    });
  }

  // ── Chemin SebPay / FeexPay / PayDunya ─────────────────────────────────────
  // Zone SebPay, FeexPay ou PayDunya (toujours sa page de paiement) seulement. Wave/Orange = lien de l'opérateur ; MTN/Moov = push ;
  // compte sans « API directe » = page de paiement SebPay (sebpay.ts).
  const sebpayCreds = gateway === "sebpay" && !viaSaspay && !operatorViaGenius ? await getOrgSebpayCreds(org.id) : null;
  const feexpayCreds = gateway === "feexpay" && !viaSaspay && !operatorViaGenius ? await getOrgFeexpayCreds(org.id) : null;
  const paydunyaCreds = gateway === "paydunya" && !viaSaspay && !operatorViaGenius ? await getOrgPaydunyaCreds(org.id) : null;
  if (sebpayCreds || feexpayCreds || paydunyaCreds) {
    if (sebpayCreds && !sebpayOperator(methodRaw)) {
      return corsJson({ error: "Opérateur non pris en charge." }, { status: 400 });
    }
    const otp = String(body.otp ?? "").replace(/[^0-9]/g, "");
    if (otp && !/^[0-9]{4,8}$/.test(otp)) {
      return corsJson({ error: "Code de paiement invalide." }, { status: 400 });
    }
    const [claim] = await db
      .update(portalOrders)
      .set({ status: "payment_initiating", claimedAt: new Date(), failureReason: null })
      .where(
        and(
          eq(portalOrders.id, order.id),
          eq(portalOrders.orgId, org.id),
          eq(portalOrders.status, "pending"),
          isNull(portalOrders.paymentReference),
        ),
      )
      .returning({ id: portalOrders.id });
    if (!claim) {
      return corsJson({ error: "Cette commande est déjà en cours de paiement." }, { status: 409 });
    }
    void prewarmPortalVoucherProfile(order.id);

    const chargeInput = {
      orderId: order.id,
      amountFcfa: order.priceCents ?? 0,
      method: methodRaw,
      phone: order.phone,
      description: `Forfait ${order.packageName ?? "WiFi"} — WiFi`,
      ...(otp ? { otp } : {}),
      returnUrl: appendPortalTheme(
        `${appUrl()}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}`,
        theme,
      ),
    };
    const charge: FeexpayChargeResult = feexpayCreds
      ? await createFeexpayCharge(feexpayCreds, chargeInput)
      : paydunyaCreds
        ? await createPaydunyaCharge(paydunyaCreds, {
            ...chargeInput,
            storeName: org.name,
            callbackUrl: `${appUrl()}/api/payments/paydunya/webhook?org=${org.id}`,
          })
      : await createSebpayCharge(sebpayCreds!, {
          ...chargeInput,
          callbackUrl: `${appUrl()}/api/payments/sebpay/webhook?org=${org.id}`,
        });
    if (!charge.ok) {
      await db
        .update(portalOrders)
        .set({ status: "pending", claimedAt: null, failureReason: charge.error })
        .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")));
      if (charge.otpRequired) {
        return corsJson({
          checkoutUrl: null,
          action: { kind: "otp", ...(charge.otp ?? SEBPAY_OTP), resubmit: true },
          lane: false,
          smsSent: false,
        });
      }
      // Refus → Genius Pay, sinon SasPay, s'ils sont actifs. Sauf si une demande
      // est peut-être déjà sur le téléphone : jamais deux débits.
      const next = charge.maybeSent
        ? null
        : available.has("genius_pay")
        ? { viaGenius: true }
        : available.has("saspay")
          ? { viaSaspay: true }
          : null;
      if (next) {
        console.error(JSON.stringify({ level: "warn", msg: `portal ${gateway} refused, switching gateway`, orderId: order.id, method: methodRaw, next, error: charge.error }));
        return retry(next);
      }
      return corsJson({ error: charge.error }, { status: 422 });
    }
    const [updated] = await db
      .update(portalOrders)
      .set({
        provider: feexpayCreds ? "feexpay" : paydunyaCreds ? "paydunya" : "sebpay",
        paymentReference: charge.reference,
        status: "pending",
        claimedAt: null,
        failureReason: null,
      })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")))
      .returning({ id: portalOrders.id });
    if (!updated) {
      return corsJson({ error: "Paiement créé mais commande non mise à jour." }, { status: 500 });
    }
    if (charge.checkoutUrl) {
      // Hôte du lien opérateur non garanti par la passerelle : tracé pour le diagnostic.
      console.log(JSON.stringify({ level: "info", msg: `${gateway} checkout`, method: methodRaw, host: URL.canParse(charge.checkoutUrl) ? new URL(charge.checkoutUrl).hostname : "" }));
    }
    const { lane, smsSent } =
      charge.checkoutUrl && body.captive === true
        ? await openPaymentLaneForOrder({ ...order, orgId: org.id, checkoutUrl: charge.checkoutUrl })
        : { lane: false, smsSent: false };
    return corsJson({
      checkoutUrl: charge.checkoutUrl,
      action: charge.checkoutUrl ? null : { kind: "push" },
      lane,
      smsSent,
    });
  }

  // ── Chemin PaiementPro (Orange / MTN / Moov de Côte d'Ivoire) ──────────────
  // Gateway « Préféré » du compte geniuspay.ci. Il se force avec
  // payment_method="paiementpro" : `gateway` = "paiementpro" est refusé (422
  // « validation.in », 02/01/2027). Orange = page mpayment (ouvre Max it) ;
  // MTN/Moov = demande envoyée au téléphone, le portail ouvre l'app.
  // Refus → v4 puis SasPay, comme avant.
  let paiementProError: string | null = null;
  const payerInCI =
    PAIEMENTPRO_METHODS.has(methodRaw) &&
    (countryForIntlPhone(order.phone.replace(/[^0-9]/g, ""))?.iso2 ?? (await getOrgDial(org.id)).iso2) === "CI";
  // MTN avec clé v4 : page Paystack (chemin v4 plus bas), demandé par
  // l'exploitant le 02/01/2027. Paystack refuse → PaiementPro (noPaystack).
  // Moov n'y va pas : Paystack ne le propose pas en Côte d'Ivoire.
  const mtnPaystack =
    payerInCI && methodRaw === "mtn_money" && body.noPaystack !== true && Boolean(await getOrgGeniusV4Key(org.id));
  const ppCreds =
    payerInCI && !mtnPaystack
      ? await getOrgGeniusCreds(org.id)
      : null;
  if (ppCreds) {
    const [claim] = await db
      .update(portalOrders)
      .set({ status: "payment_initiating", claimedAt: new Date(), failureReason: null })
      .where(
        and(
          eq(portalOrders.id, order.id),
          eq(portalOrders.orgId, org.id),
          eq(portalOrders.status, "pending"),
          isNull(portalOrders.paymentReference),
        ),
      )
      .returning({ id: portalOrders.id });
    if (!claim) {
      return corsJson({ error: "Cette commande est déjà en cours de paiement." }, { status: 409 });
    }
    void prewarmPortalVoucherProfile(order.id);
    const amountFcfa = order.priceCents ?? 0;
    const paid = `${appUrl()}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}`;
    const created = await createOrgPayment(ppCreds, {
      amountFcfa,
      description: `Forfait ${order.packageName ?? "WiFi"} — WiFi`,
      // Nom + e-mail EXIGÉS : sans eux GeniusPay renvoie sa propre page
      // (customer_details_required) au lieu du lien PaiementPro.
      customer: { name: "Client WiFi", email: "wifi@safelinkhub.io", phone: order.phone, country: "CI" },
      paymentMethod: "paiementpro",
      metadata: { orderId: order.id, slug, kind: "portal" },
      successUrl: appendPortalTheme(paid, theme),
      errorUrl: appendPortalTheme(`${paid}&status=error`, theme),
    });
    let checkoutUrl: string | null = null;
    let maybeSent = false;
    let badNumber = false;
    if (!created.ok) {
      paiementProError = created.error;
    } else if (methodRaw === "orange_money") {
      checkoutUrl = await preselectPaiementPro(created.paymentUrl, methodRaw, "CI");
      // Pas la page Orange (qui ouvre Max it) : autant passer à la v4.
      if (!isAppPayPage(methodRaw, checkoutUrl)) paiementProError = "Page Orange Money indisponible.";
    } else {
      const method = methodRaw as "mtn_money" | "moov_money";
      const push = await pushPaiementPro({
        paymentUrl: created.paymentUrl,
        method,
        reference: created.reference,
        amountFcfa,
        phone: order.phone,
      });
      if (push.ok) {
        void watchPaiementPro(push, { method, amountFcfa });
      } else {
        paiementProError = push.error;
        maybeSent = push.maybeSent;
        badNumber = push.badNumber === true;
      }
    }
    // maybeSent : on garde la référence pour honorer un paiement quand même validé.
    if (created.ok && (!paiementProError || maybeSent)) {
      const [updated] = await db
        .update(portalOrders)
        .set({ provider: "genius_pay", paymentReference: created.reference, status: "pending", claimedAt: null, failureReason: null })
        .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")))
        .returning({ id: portalOrders.id });
      if (!updated) {
        return corsJson({ error: "Paiement créé mais commande non mise à jour." }, { status: 500 });
      }
      return corsJson({ checkoutUrl, action: checkoutUrl ? null : { kind: "push" }, lane: false, smsSent: false });
    }
    console.error(
      JSON.stringify({ level: "warn", msg: "portal paiementpro refused, falling back", orderId: order.id, method: methodRaw, error: paiementProError }),
    );
    await db
      .update(portalOrders)
      .set({ status: "pending", claimedAt: null, failureReason: paiementProError })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")));
    if (badNumber) return corsJson({ error: paiementProError }, { status: 422 });
  }

  // ── Chemin GeniusPay v4 (Orange / MTN / Moov) ──────────────────────────────
  // Avec la clé v4 de l'org, la v4 renvoie l'action client : deep_link (ouvre
  // l'app de l'opérateur, comme Wave), OTP (Orange *144*82#) ou push (code PIN
  // sur le téléphone). Échec → repli sur le parcours v1 (PaiementPro) plus bas.
  const v4Key = V4_PORTAL_METHODS.has(methodRaw) ? await getOrgGeniusV4Key(org.id) : null;
  if (v4Key) {
    const [claim] = await db
      .update(portalOrders)
      .set({ status: "payment_initiating", claimedAt: new Date(), failureReason: null })
      .where(
        and(
          eq(portalOrders.id, order.id),
          eq(portalOrders.orgId, org.id),
          eq(portalOrders.status, "pending"),
          isNull(portalOrders.paymentReference),
        ),
      )
      .returning({ id: portalOrders.id });
    if (!claim) {
      return corsJson({ error: "Cette commande est déjà en cours de paiement." }, { status: 409 });
    }
    void prewarmPortalVoucherProfile(order.id);
    const v4Country =
      countryForIntlPhone(order.phone.replace(/[^0-9]/g, ""))?.iso2 ?? (await getOrgDial(org.id)).iso2;
    const paid = `${appUrl()}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}`;
    const v4Input = {
      reference: order.id,
      amountFcfa: order.priceCents ?? 0,
      countryCode: v4Country && v4Country !== "XX" ? v4Country : "CI",
      method: methodRaw,
      // Djamo : lien d'app valable pour tout compte Djamo, sans numéro. Préparé
      // au chargement : rien n'est notifié à qui ne l'a pas choisi.
      phone: methodRaw === "djamo" ? "" : order.phone,
      description: `Forfait ${order.packageName ?? "WiFi"} — WiFi`,
      successUrl: appendPortalTheme(paid, theme),
      cancelUrl: appendPortalTheme(`${paid}&status=error`, theme),
      metadata: { orderId: order.id, slug, kind: "portal" },
      ...((await getOrgSalesToPayout(org.id)) ? { purpose: "payout" as const } : {}),
    };
    // Prestataires forcés par opérateur (V4_PORTAL_PROVIDERS), essayés dans
    // l'ordre jusqu'au premier qui accepte. Paystack : MTN seulement.
    const providers: (string | undefined)[] = mtnPaystack ? ["paystack"] : V4_PORTAL_PROVIDERS[methodRaw] ?? [undefined];
    let v4: Awaited<ReturnType<typeof initiateV4Payment>> = { ok: false, error: "Aucun prestataire." };
    for (const provider of providers) {
      v4 = await initiateV4Payment(v4Key, provider ? { ...v4Input, provider } : v4Input);
      if (v4.ok && !provider && V4_REFUSED_AUTO_PROVIDERS.has(v4.payment.provider ?? "")) {
        v4 = { ok: false, error: `Prestataire ${v4.payment.provider} refusé au portail.` };
      }
      if (v4.ok) break;
      console.error(JSON.stringify({ level: "warn", msg: "portal v4 provider refused", orderId: order.id, method: methodRaw, provider, error: v4.error }));
    }
    if (v4.ok) {
      const [updated] = await db
        .update(portalOrders)
        .set({
          provider: "geniuspay_v4",
          paymentReference: v4.payment.transactionId,
          status: "pending",
          claimedAt: null,
          failureReason: null,
        })
        .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")))
        .returning({ id: portalOrders.id });
      if (!updated) {
        return corsJson({ error: "Paiement créé mais commande non mise à jour." }, { status: 500 });
      }
      const { action } = v4.payment;
      return corsJson({
        // Lien à toucher : l'app de l'opérateur, sinon sa page web. Vide pour
        // OTP / push (rien à ouvrir : la page affiche la consigne).
        checkoutUrl: action.kind === "app" || action.kind === "redirect" ? action.url : null,
        fallbackUrl: v4.payment.checkoutUrl,
        action,
        lane: false,
        smsSent: false,
      });
    }
    console.error(
      JSON.stringify({ level: "warn", msg: "portal v4 initiate failed, falling back to v1", orderId: order.id, method: methodRaw, error: v4.error }),
    );
    await db
      .update(portalOrders)
      .set({ status: "pending", claimedAt: null })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")));
    if (mtnPaystack) return retry({ noPaystack: true });
    // Genius Pay refuse → SasPay s'il est actif (push sur le téléphone, le
    // portail ouvre l'app) plutôt que le checkout v1/Paystack.
    if (!viaSaspay && !viaGenius && saspayNetwork(methodRaw) && available.has("saspay")) {
      return retry({ viaSaspay: true });
    }
  }

  const creds = await getOrgGeniusCreds(org.id);
  if (!creds) {
    return corsJson({ error: "Paiement en ligne non configuré." }, { status: 400 });
  }
  // Le pays est transmis explicitement à GeniusPay : ne pas laisser son
  // auto-détection deviner un mauvais pays à partir d'un numéro sans « + ».
  // Priorité au pays du NUMÉRO du client (sélecteur de pays du portail : un
  // client guinéen/camerounais paie avec son propre pays), repli sur celui de
  // l'org. Résolu AVANT le claim pour qu'une erreur DB ne laisse pas la
  // commande bloquée en payment_initiating.
  const phoneCountry = countryForIntlPhone(order.phone.replace(/[^0-9]/g, ""));
  const iso2 = phoneCountry?.iso2 ?? (await getOrgDial(org.id)).iso2;

  // Résolution du rail. wave → DIRECT (pay.wave.com). orange_money/mtn_money →
  // PawaPay avec le code opérateur du pays du client (indispo → checkout hébergé).
  // Reste → omis (checkout hébergé, liste tous les moyens).
  //
  // ⚠️ WAVE DOIT RESTER EN DIRECT. Tenté (v133) de le router par le checkout
  // hébergé pour bénéficier de la redirection success_url : ÉCHEC — le checkout
  // hébergé envoie Wave sur PAYSTACK (checkout.paystack.com) qui refuse la
  // transaction (« Cette transaction n'est pas valide »). Le direct pay.wave.com
  // marche. Le retour vers la page du code pour Wave passe donc par l'onglet du
  // portail qui sonde /portal/paid (fix v130), pas par une redirection GeniusPay.
  let paymentMethod: string | undefined;
  if (methodRaw === "wave") paymentMethod = "wave";
  // Déjà refusé plus haut → checkout hébergé.
  else if (PAIEMENTPRO_METHODS.has(methodRaw) && !paiementProError) paymentMethod = "paiementpro";

  const [claim] = await db
    .update(portalOrders)
    .set({ status: "payment_initiating", claimedAt: new Date(), failureReason: null })
    .where(
      and(
        eq(portalOrders.id, order.id),
        eq(portalOrders.orgId, org.id),
        eq(portalOrders.status, "pending"),
        isNull(portalOrders.paymentReference),
      ),
    )
    .returning({ id: portalOrders.id });
  if (!claim) {
    return corsJson({ error: "Cette commande est déjà en cours de paiement." }, { status: 409 });
  }

  // Pré-provisionne le profil du forfait sur le routeur EN ARRIÈRE-PLAN pendant
  // que le client paie (~15-30 s) → à la fulfillment le profil existe déjà et la
  // création du ticket est rapide (évite ~4 s sur les routeurs pas
  // pré-provisionnés, ex. MAMBA WIFI). Best-effort, détaché (conteneur persistant).
  void prewarmPortalVoucherProfile(order.id);

  const base = appUrl();
  const paymentInput = {
    amountFcfa: order.priceCents ?? 0,
    description: `Forfait ${order.packageName ?? "WiFi"} — WiFi`,
    customer: {
      phone: order.phone,
      ...(iso2 && iso2 !== "XX" ? { country: iso2 } : {}),
    },
    paymentMethod,
    metadata: { orderId: order.id, slug, kind: "portal" },
    successUrl: appendPortalTheme(
      `${base}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}`,
      theme,
    ),
    errorUrl: appendPortalTheme(
      `${base}/portal/paid?orderId=${order.id}&slug=${encodeURIComponent(slug)}&status=error`,
      theme,
    ),
  };
  let payment: Awaited<ReturnType<typeof createOrgPayment>> =
    // MTN/Moov : un message clair plutôt qu'une page web à remplir.
    (methodRaw === "mtn_money" || methodRaw === "moov_money") && paiementProError
      ? { ok: false, error: paiementProError }
      : await createOrgPayment(creds, paymentInput);
  // Passerelle forcée refusée → repli sur le checkout HÉBERGÉ GeniusPay (le
  // client y choisit son opérateur). Wave reste en direct : son repli hébergé
  // part sur Paystack, cassé.
  // MTN exclu : le checkout hébergé l'envoie chez Paystack (« unable to process
  // transaction ») — jamais de Paystack au portail captif.
  if (!payment.ok && paymentMethod && paymentMethod !== "wave" && methodRaw !== "mtn_money") {
    console.error(
      JSON.stringify({
        level: "warn",
        msg: "portal forced rail rejected, falling back to hosted checkout",
        orderId: order.id,
        method: methodRaw,
        error: payment.error,
      }),
    );
    payment = await createOrgPayment(creds, { ...paymentInput, paymentMethod: undefined });
  }
  if (!payment.ok) {
    await db
      .update(portalOrders)
      .set({ status: "pending", claimedAt: null, failureReason: payment.error })
      .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")));
    // Genius Pay refuse (ex. Wave en zone Genius Pay) → SasPay, s'il est actif.
    if (!viaSaspay && !viaGenius && saspayNetwork(methodRaw) && available.has("saspay")) {
      return retry({ viaSaspay: true });
    }
    // 422, PAS 502 : Cloudflare remplace toute réponse 502 de l'origine par
    // sa page « error code: 502 » (texte brut) — le portail ne pouvait plus
    // lire le message et Safari affichait « The string did not match the
    // expected pattern ».
    return corsJson({ error: payment.error }, { status: 422 });
  }

  const [updated] = await db
    .update(portalOrders)
    .set({
      paymentReference: payment.reference,
      status: "pending",
      claimedAt: null,
      failureReason: null,
    })
    .where(and(eq(portalOrders.id, order.id), eq(portalOrders.status, "payment_initiating")))
    .returning({ id: portalOrders.id });
  if (!updated) {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "portal payment reference attach failed",
        route: "/api/portal/[slug]/pay",
        orderId: order.id,
        reference: payment.reference,
      }),
    );
    return corsJson({ error: "Paiement créé mais commande non mise à jour." }, { status: 500 });
  }

  // VOIE DE PAIEMENT (mini-navigateur captif) — voir payment-lane-open.ts.
  const { lane, smsSent } =
    body.captive === true
      ? await openPaymentLaneForOrder({ ...order, orgId: org.id, checkoutUrl: payment.paymentUrl })
      : { lane: false, smsSent: false };

  // PaiementPro : opérateur présélectionné → le client arrive directement sur
  // l'étape de paiement (sans rechoisir pays + opérateur).
  const checkoutUrl = await preselectPaiementPro(payment.paymentUrl, methodRaw, iso2);
  return corsJson({ checkoutUrl, lane, smsSent });
}
