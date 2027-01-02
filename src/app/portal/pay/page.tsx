// Page de paiement hébergée SafeLinkHub (safelinkhub.io). Le portail captif y
// redirige APRÈS l'OTP (voir /initiate → payUrl). Elle est fiable derrière le
// portail captif (même origine, walled-garden) et affiche les moyens de
// paiement au lieu de tomber sur le checkout hébergé GeniusPay qui ne proposait
// qu'Orange Money en USSD *144# (injouable sur iOS captif). Le client choisit un
// moyen → POST /api/portal/[slug]/pay → redirection vers le rail (ex. Wave).
//
// Habillage : charte safelinkhub.io (Slate — lime / encre / blanc), même
// squelette que /portal/purchase (PortalExperience.module.css). Le thème du
// point de vente (accent/surface/text) continue d'être TRANSMIS aux pages
// suivantes mais n'habille pas cette page : c'est SafeLinkHub qui encaisse.

import type { CSSProperties, ReactNode } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, packages, portalOrders } from "@/lib/db/schema";
import {
  SLATE_PORTAL_THEME,
  portalCssVars,
  portalThemeFromParams,
  portalThemeSearch,
} from "@/lib/portal/theme";
import { getOrgGeniusV4Key } from "@/lib/payment-gateways/geniuspay-v4";
import { availablePortalGateways, operatorGoesToGenius, resolvePortalGateway } from "@/lib/portal/router-gateway";
import PayMethods from "./PayMethods";
import styles from "../PortalExperience.module.css";
import { Stepper } from "../Stepper";

function fcfa(n: number): string {
  return `${n.toLocaleString("fr-FR")} XOF`;
}

function Shell({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <main className={styles.shell} style={portalCssVars(SLATE_PORTAL_THEME) as CSSProperties}>
      <div className={styles.frame}>
        <div className={styles.statusRow}>
          <span className={styles.brand}>
            <span aria-hidden="true" className={styles.brandMark} /> SafeLinkHub
          </span>
          <span className={styles.statusPill}>Paiement sécurisé</span>
        </div>
        <section className={`${styles.card} ${error ? styles.errorCard : ""}`}>{children}</section>
      </div>
    </main>
  );
}

export default async function PortalPayPage({
  searchParams,
}: {
  searchParams: Promise<{
    orderId?: string;
    slug?: string;
    accent?: string;
    surface?: string;
    text?: string;
    menu?: string;
  }>;
}) {
  const params = await searchParams;
  const { orderId, slug } = params;
  const theme = portalThemeFromParams(params);

  if (!orderId || !slug) {
    return (
      <Shell error>
        <p className={styles.eyebrow}>Lien indisponible</p>
        <h1 className={styles.title}>Lien de paiement invalide</h1>
        <p className={styles.copy}>Repassez par le portail Wi-Fi pour choisir votre forfait.</p>
      </Shell>
    );
  }

  const db = getDb();
  const [order] = await db
    .select({
      status: portalOrders.status,
      paymentReference: portalOrders.paymentReference,
      priceCents: portalOrders.priceCents,
      packageName: packages.name,
      orgSlug: organizations.slug,
      orgId: portalOrders.orgId,
      routerId: portalOrders.routerId,
      phone: portalOrders.phone,
    })
    .from(portalOrders)
    .leftJoin(packages, eq(packages.id, portalOrders.packageId))
    .leftJoin(organizations, eq(organizations.id, portalOrders.orgId))
    .where(eq(portalOrders.id, orderId))
    .limit(1);

  if (!order || order.orgSlug !== slug) {
    return (
      <Shell error>
        <p className={styles.eyebrow}>Lien indisponible</p>
        <h1 className={styles.title}>Commande introuvable</h1>
        <p className={styles.copy}>Repassez par le portail Wi-Fi pour choisir votre forfait.</p>
      </Shell>
    );
  }

  // Déjà payée / en cours / honorée → on montre le suivi, pas un nouveau paiement.
  if (order.status !== "pending" || order.paymentReference) {
    redirect(
      `/portal/paid?orderId=${orderId}&slug=${encodeURIComponent(slug)}&${portalThemeSearch(theme)}`,
    );
  }

  const hasV4 = Boolean(order.orgId && (await getOrgGeniusV4Key(order.orgId)));
  const gateway = order.orgId ? await resolvePortalGateway(order.orgId, order.routerId) : null;
  const available = order.orgId ? await availablePortalGateways(order.orgId) : new Set<never>();
  // Préparés dès le chargement : seulement les moyens qui donnent un LIEN, sans
  // demande envoyée au téléphone. v4 : MTN/Moov = push → jamais d'avance ;
  // Orange = page mpayment (lien d'app Max it, rien envoyé au téléphone) et
  // Djamo = lien p.djamo.com (sans numéro) → préparés : la tuile ouvre l'app
  // SUR le paiement en UN tap. SasPay : seuls ceux routés vers
  // Genius Pay (lien, sans push).
  // MTN/Moov : push pour tous (PaiementPro), donc jamais d'avance.
  const prefetch = hasV4
    ? ["orange_money", "djamo"]
    : gateway !== "saspay" || operatorGoesToGenius(gateway, "orange_money", available)
      ? ["orange_money"]
      : [];

  return (
    <Shell>
      <p className={styles.eyebrow}>Achat Wi-Fi</p>
      <h1 className={styles.title}>Payer votre forfait</h1>
      <Stepper current={2} />
      <div className={styles.planSummary}>
        <p className={styles.planLabel}>Forfait sélectionné</p>
        <p className={styles.planName}>{order.packageName ?? "Forfait Wi-Fi"}</p>
        <p className={styles.planPrice}>{fcfa(order.priceCents ?? 0)}</p>
      </div>
      <PayMethods
        slug={slug}
        orderId={orderId}
        theme={theme}
        phone={order.phone}
        // SebPay : rien d'avance (ses collectes peuvent solliciter le téléphone),
        // sauf Djamo qui reste chez Genius Pay. FeexPay : Orange seulement (page
        // mpayment, rien envoyé au téléphone).
        prefetch={
          gateway === "paydunya"
            ? [] // une facture par ouverture de page : créée seulement au tap
            : gateway === "sebpay"
            ? prefetch.filter((m) => m === "djamo")
            : gateway === "feexpay"
              ? prefetch.filter((m) => m === "orange_money")
              : prefetch
        }
        djamo={hasV4 || gateway === "feexpay" || gateway === "paydunya"}
        menuOpen
        // MTN = page Paystack (clé v4) : la page s'ouvre au toucher, pas l'app.
        mtnPage={
          hasV4 && (gateway === "genius_pay" || operatorGoesToGenius(gateway, "mtn_money", available))
        }
        card={(gateway !== "saspay" && gateway !== "sebpay" && gateway !== "feexpay") || available.has("genius_pay")}
        operatorsV4={Boolean(
          order.orgId &&
            (hasV4 ||
              // Zone SasPay : MTN/Moov y restent (push direct) → préparés au
              // tap, jamais d'avance (sinon push pour un opérateur non choisi).
              gateway === "saspay" ||
              gateway === "sebpay" ||
              gateway === "feexpay" ||
              gateway === "paydunya"),
        )}
      />
    </Shell>
  );
}
