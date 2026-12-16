// Reprise du paiement dans Chrome après la fenêtre Wi-Fi Android — voir
// src/lib/portal/lane-resume.ts.
import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, packages, portalOrders, routers } from "@/lib/db/schema";
import { SLATE_PORTAL_THEME, portalCssVars } from "@/lib/portal/theme";
import { laneNotes, latestPerPhone, maskPhone, tunnelIpParam } from "@/lib/portal/lane-resume";
import styles from "../PortalExperience.module.css";

export const dynamic = "force-dynamic";

const payHref = (orderId: string, slug: string) =>
  `/portal/pay?${new URLSearchParams({ orderId, slug })}`;

export default async function PortalResumePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const tunnelIp = tunnelIpParam((await searchParams).t);
  const db = getDb();
  const [router] = tunnelIp
    ? await db.select({ id: routers.id }).from(routers).where(eq(routers.tunnelIp, tunnelIp)).limit(1)
    : [];
  // Voie Wave ouverte sur ce routeur : Chrome part DROIT sur le lien Wave —
  // redirection dans la foulée de l'intent de la fenêtre Wi-Fi, l'app Wave
  // s'ouvre sans autre tap. Plusieurs clients en même temps : chacun touche
  // son numéro (jamais le lien d'un autre : il paierait SA commande).
  const lanes = router ? laneNotes(router.id) : [];
  if (lanes.length === 1) redirect(lanes[0].link);
  // Repli (voie non notée, ex. redéploiement entre-temps) : commandes
  // « originales » (sans référence : la page /portal/pay les exige) des 30
  // dernières minutes sur ce routeur.
  const rows = router && lanes.length === 0
    ? await db
        .select({
          id: portalOrders.id,
          mac: portalOrders.mac,
          phone: portalOrders.phone,
          slug: organizations.slug,
          packageName: packages.name,
        })
        .from(portalOrders)
        .innerJoin(organizations, eq(organizations.id, portalOrders.orgId))
        .leftJoin(packages, eq(packages.id, portalOrders.packageId))
        .where(
          and(
            eq(portalOrders.routerId, router.id),
            eq(portalOrders.status, "pending"),
            isNull(portalOrders.paymentReference),
            gte(portalOrders.createdAt, sql`now() - interval '30 minutes'`),
          ),
        )
        .orderBy(desc(portalOrders.createdAt))
        .limit(20)
    : [];
  const orders = latestPerPhone(rows);
  if (orders.length === 1) redirect(payHref(orders[0].id, orders[0].slug));

  return (
    <main className={styles.shell} style={portalCssVars(SLATE_PORTAL_THEME) as CSSProperties}>
      <div className={styles.frame}>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Paiement Wi-Fi</p>
          {lanes.length > 1 ? (
            <>
              <h1 className={styles.title}>Ouvrir Wave</h1>
              <p className={styles.copy}>Touchez votre numéro :</p>
              {lanes.map((l) => (
                <a key={l.mac} className={styles.primaryButton} style={{ display: "block", textAlign: "center", marginTop: 10 }} href={l.link}>
                  {maskPhone(l.phone)}
                </a>
              ))}
            </>
          ) : orders.length === 0 ? (
            <>
              <h1 className={styles.title}>Aucun paiement en cours</h1>
              <p className={styles.copy}>Reconnectez-vous au Wi-Fi et choisissez votre forfait sur le portail.</p>
            </>
          ) : (
            <>
              <h1 className={styles.title}>Continuer mon paiement</h1>
              <p className={styles.copy}>Touchez votre numéro :</p>
              {orders.map((o) => (
                <a key={o.id} className={styles.primaryButton} style={{ display: "block", textAlign: "center", marginTop: 10 }} href={payHref(o.id, o.slug)}>
                  {maskPhone(o.phone)}
                  {o.packageName ? ` — ${o.packageName}` : ""}
                </a>
              ))}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
