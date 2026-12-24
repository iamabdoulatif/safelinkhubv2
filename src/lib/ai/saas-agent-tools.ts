import "server-only";
import { and, desc, eq, gte, ilike, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { packages, portalOrders, routers, supportTickets } from "@/lib/db/schema";
import { isSuperAdmin, type SessionPayload } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { listSupportTickets } from "@/lib/support/actions";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { searchSite, type SearchHit } from "@/lib/search/queries";
import type { ToolExecutor } from "./saas-agent";
import { keywords, readHours, readText } from "./saas-agent-args";

/**
 * Les fonctions de l'agent. Lecture seule, sauf signaler_probleme qui crée une
 * demande au support. Toutes partent de la SESSION, jamais d'un identifiant
 * venu du modèle : même détourné, il ne sort pas du compte de l'utilisateur.
 *
 * Ce qui est renvoyé part chez Mistral : ni mot de passe, ni adresse IP, ni
 * numéro de client.
 */
export function agentTools(session: SessionPayload): ToolExecutor {
  const db = getDb();
  const mine = async () => and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session));

  const tools: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {
    async etat_routeurs(args) {
      const nom = readText(args.nom, 60);
      const rows = await db
        .select({
          nom: routers.name, modele: routers.model, etat: routers.status, synchro: routers.lastSyncAt,
          utilisateurs: routers.activeUsers, cpu: routers.cpuLoad, memoire: routers.memoryUsage,
          mikhmon: routers.mikhmonContainerRunning, wifi: routers.wifiSsid,
        })
        .from(routers)
        .where(and(await mine(), nom ? ilike(routers.name, `%${nom.replace(/[%_\\]/g, "\\$&")}%`) : undefined))
        .orderBy(routers.name)
        .limit(40);
      if (rows.length === 0) return { routeurs: [], note: nom ? "Aucun routeur de ce nom dans ce compte." : "Aucun routeur dans ce compte." };
      return {
        routeurs: rows.map(({ synchro, etat, mikhmon, ...r }) => ({
          ...r,
          etat: etat === "online" ? "en ligne" : etat === "offline" ? "hors ligne" : etat === "pending" ? "installation non terminée" : etat,
          derniere_synchro: synchro ? `il y a ${Math.round((Date.now() - synchro.getTime()) / 60_000)} min` : "jamais",
          mikhmon: mikhmon === null ? "inconnu" : mikhmon ? "démarré" : "arrêté",
        })),
      };
    },

    async ventes_portail(args) {
      const heures = readHours(args.heures);
      const where = and(gte(portalOrders.createdAt, new Date(Date.now() - heures * 3_600_000)), await mine());
      const [totaux, difficultes] = await Promise.all([
        db
          .select({ statut: portalOrders.status, nombre: sql<number>`count(*)::int`, /* « Cents » dans le nom, francs entiers en base. */ montant_fcfa: sql<number>`coalesce(sum(${portalOrders.priceCents}), 0)::int` })
          .from(portalOrders)
          .innerJoin(routers, eq(routers.id, portalOrders.routerId))
          .where(where)
          .groupBy(portalOrders.status),
        db
          .select({ routeur: routers.name, forfait: packages.name, statut: portalOrders.status, raison: portalOrders.failureReason, sms: portalOrders.smsStatus, date: portalOrders.createdAt })
          .from(portalOrders)
          .innerJoin(routers, eq(routers.id, portalOrders.routerId))
          .leftJoin(packages, eq(packages.id, portalOrders.packageId))
          .where(and(where, inArray(portalOrders.status, ["paid", "fulfilling", "failed"])))
          .orderBy(desc(portalOrders.createdAt))
          .limit(10),
      ]);
      return {
        heures, totaux, difficultes,
        lexique: "pending = commande ouverte, pas encore payée ; paid/fulfilling = payée, code en cours de livraison ; fulfilled = payée et code livré ; failed = paiement échoué, annulé ou expiré (voir raison).",
      };
    },

    async mes_demandes() {
      const rows = await listSupportTickets();
      return rows.slice(0, 15).map((t) => ({
        sujet: t.subject, statut: t.status === "resolved" ? "résolu" : "ouvert", date: t.createdAt,
        ...(isSuperAdmin(session.role) ? { organisation: t.orgName, message: t.message.slice(0, 400) } : {}),
      }));
    },

    async rechercher_aide(args) {
      const dict = await getDictionary("fr");
      const found = new Map<string, SearchHit>();
      for (const mot of keywords(readText(args.question, 200))) {
        for (const hit of await searchSite(mot, "fr", dict)) found.set(hit.href, hit);
      }
      return [...found.values()].slice(0, 6).map((h) => ({ titre: h.title, resume: h.excerpt, lien: h.href }));
    },

    async signaler_probleme(args) {
      const sujet = readText(args.sujet, 140);
      const description = readText(args.description, 3000);
      if (!sujet || !description) return { erreur: "Sujet et description requis." };
      const gravite = ["bloquant", "gênant", "question"].includes(String(args.gravite)) ? String(args.gravite) : "gênant";
      await db.insert(supportTickets).values({
        orgId: session.orgId,
        createdBy: session.userId,
        subject: `[Assistant · ${gravite}] ${sujet}`,
        message: description,
      });
      return { transmis: true, suivi: "/admin/support" };
    },
  };

  return async (name, args) => (Object.hasOwn(tools, name) ? tools[name](args) : { erreur: "Fonction inconnue." });
}
