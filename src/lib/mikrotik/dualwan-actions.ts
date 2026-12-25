"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { bridges, routerDualwanJobs } from "@/lib/db/schema";
import { getSession, isSuperAdmin, requireCapability } from "@/lib/auth/session";
import { getRouterForOrg } from "@/lib/org/member-sites";
import { getAppUrl } from "@/lib/net/app-url";
import { decryptSecret } from "./crypto";
import { ensureSshTunnelAccess } from "./ssh-tunnel-access";
import { connectToRouter } from "./router-sync";
import { removeDualWanConfig } from "./dualwan-remove";
import { DUALWAN_DEFAULTS, starlinkPair, type DualWanForm } from "./dualwan-defaults";
import { dualWanPaidFor, getAutoSetupGateConfig } from "@/lib/billing/auto-setup-gate-config";
import { findPaidAuthorization } from "@/lib/billing/auto-setup-authorization-service";

/**
 * PROVISIONNEMENT DUAL WAN STARLINK — délégué à n8n (docs/n8n/dualwan.md).
 *
 * n8n fait le travail LUI-MÊME en SSH, par le tunnel VPN : il tourne sur le
 * même serveur que la plateforme. Elle lui envoie l'adresse de tunnel du
 * routeur et son compte RouterOS, puis attend la notification sur
 * /api/internal/n8n/dualwan/<jobId>. Aucun accès SSH public n'est requis : un
 * routeur qui sort de l'auto-setup n'en a pas.
 */

// Réseau interne du serveur : le mot de passe du routeur n'en sort pas.
const WEBHOOK_URL =
  process.env.N8N_DUALWAN_WEBHOOK_URL ?? "http://slh-n8n:5678/webhook/slh-dualwan-starlink";
// Au-delà, un « running » sans callback = n8n a perdu l'exécution (timeout 300 s côté workflow).
const STALE_MS = 10 * 60 * 1000;
const IDENT = /^[A-Za-z0-9_.-]+$/;

async function autorise(routerId: string, mode: "read" | "write") {
  const session = mode === "read" ? await getSession() : await requireCapability("routers");
  if (!session) return null;
  // Point de passage : org + périmètre de sites (RBAC) + bypass superadmin.
  const router = await getRouterForOrg(routerId, session);
  if (!router) return null;
  return router;
}

function isStale(job: typeof routerDualwanJobs.$inferSelect) {
  return job.status === "running" && Date.now() - job.createdAt.getTime() > STALE_MS;
}

export async function readDualWanJobs(routerId: string) {
  if (!(await autorise(routerId, "read"))) return { error: "Routeur introuvable." };
  const jobs = await getDb()
    .select()
    .from(routerDualwanJobs)
    .where(eq(routerDualwanJobs.routerId, routerId))
    .orderBy(desc(routerDualwanJobs.createdAt))
    .limit(10);
  return {
    jobs: jobs.map((j) => ({
      id: j.id,
      status: isStale(j) ? ("stale" as const) : (j.status as "running" | "ok" | "dry_run" | "error" | "removed" | "removed_dry_run"),
      request: j.request as Record<string, unknown>,
      result: (j.result ?? null) as null | {
        details?: Record<string, unknown> & { message?: string; step?: string; failed?: string[] };
        backup_file?: string | null;
      },
      at: j.createdAt.toISOString(),
      finishedAt: j.finishedAt?.toISOString() ?? null,
    })),
  };
}

/**
 * LE MOTEUR ACCEPTE-T-IL DE TRAVAILLER ?
 *
 * n8n peut être arrêté, ou son workflow désactivé (404). L'ancien n8n cloud
 * recevait même les demandes sans les exécuter (500, quota épuisé) : vu en
 * production le 22/09/2026, seize heures durant, sans la moindre alerte.
 *
 * L'option dual WAN étant PAYANTE, on ne la propose pas quand la pose ne peut
 * pas partir — sinon le client règle 25 000 XOF pour une configuration qui
 * n'arrivera jamais sur son routeur.
 *
 * La sonde envoie une demande volontairement INCOMPLÈTE : le nœud « Valider la
 * demande » la rejette avant le moindre accès au routeur. Seule compte la
 * réponse HTTP du webhook — 2xx : le moteur a pris la demande ; le reste : il
 * ne tourne pas. Résultat gardé une minute, et la sonde n'est tirée que si
 * l'admin s'intéresse vraiment à l'option.
 */
const SONDE_TTL_MS = 60_000;
let sonde: { at: number; ready: boolean; reason?: string } | null = null;

export async function dualWanEngineReady(): Promise<{ ready: boolean; reason?: string }> {
  // Action appelée depuis l'écran d'auto-setup : réservée aux comptes
  // connectés, sinon n'importe qui ferait tirer des requêtes vers n8n.
  if (!(await getSession())) return { ready: false, reason: "session expirée" };
  if (!process.env.N8N_INTERNAL_TOKEN) {
    return { ready: false, reason: "le jeton n8n n'est pas configuré sur la plateforme" };
  }
  if (sonde && Date.now() - sonde.at < SONDE_TTL_MS) {
    return { ready: sonde.ready, reason: sonde.reason };
  }
  const res = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.N8N_INTERNAL_TOKEN}`,
    },
    body: JSON.stringify({ router_id: "slh-preflight", dry_run: true }),
    signal: AbortSignal.timeout(10_000),
  }).catch((e: Error) => ({ ok: false, status: 0, statusText: e.message }));

  const reason = res.ok
    ? undefined
    : res.status === 0
      ? `le moteur n8n est injoignable (${res.statusText})`
      : `le moteur n8n n'exécute plus rien (HTTP ${res.status}) — workflow dual WAN désactivé ?`;
  sonde = { at: Date.now(), ready: res.ok, reason };
  return { ready: res.ok, reason };
}

export async function startDualWan(routerId: string, f: DualWanForm) {
  const router = await autorise(routerId, "write");
  if (!router) return { error: "Routeur introuvable." };
  if (!process.env.N8N_INTERNAL_TOKEN) return { error: "N8N_INTERNAL_TOKEN n'est pas configuré sur la plateforme." };
  if (!["complet", "complement"].includes(f.mode) || !["cas1", "cas2", "cas3", "cas4"].includes(f.cas)) {
    return { error: "Mode ou cas invalide." };
  }
  if (f.mode === "complement" && !f.lanInterface.trim()) {
    return { error: "En mode complément, indiquez l'interface LAN (ex. bridge-LAN, HOTSPOT)." };
  }
  for (const v of [f.lanInterface, f.wan1Interface, f.wan2Interface]) {
    if (v.trim() && !IDENT.test(v.trim())) return { error: `Nom d'interface invalide : « ${v} ».` };
  }
  if (!router.username || !router.passwordEncrypted) return { error: "Identifiants RouterOS absents sur ce routeur." };

  const db = getDb();
  const [last] = await db
    .select()
    .from(routerDualwanJobs)
    .where(and(eq(routerDualwanJobs.routerId, routerId), eq(routerDualwanJobs.status, "running")))
    .orderBy(desc(routerDualwanJobs.createdAt))
    .limit(1);
  if (last && !isStale(last)) return { error: "Un provisionnement est déjà en cours sur ce routeur." };

  if (!router.tunnelIp) return { error: "Ce routeur n'a pas de tunnel VPN SafeLinkHub : n8n ne peut pas le joindre." };
  let sshPort = 22;
  try {
    const client = await connectToRouter(router, 20000);
    try {
      await ensureSshTunnelAccess(client, undefined, router.username);
      const [service] = await client.talk(["/ip/service/print", "?name=ssh"]);
      sshPort = Number(service?.port) || 22;
    } finally {
      client.close();
    }
  } catch (e) {
    return { error: `Routeur injoignable : ${e instanceof Error ? e.message : String(e)}` };
  }

  const request = {
    site_name: router.name,
    mode: f.mode,
    cas: f.cas,
    lan_interface: f.lanInterface.trim() || undefined,
    wan1_interface: f.wan1Interface.trim() || undefined,
    wan2_interface: f.wan2Interface.trim() || undefined,
    wan1_mbps: Number(f.wan1Mbps) > 0 ? Number(f.wan1Mbps) : undefined,
    wan2_mbps: Number(f.wan2Mbps) > 0 ? Number(f.wan2Mbps) : undefined,
    detach_wan2_from_bridge: f.detachWan2FromBridge,
    dry_run: f.dryRun,
  };
  const [job] = await db.insert(routerDualwanJobs).values({ routerId, request }).returning();

  const res = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.N8N_INTERNAL_TOKEN}` },
    body: JSON.stringify({
      ...request,
      router_id: routerId,
      router_host: router.tunnelIp,
      router_port: sshPort,
      router_user: router.username,
      router_pass: decryptSecret(router.passwordEncrypted),
      callback_url: `${getAppUrl()}/api/internal/n8n/dualwan/${job.id}`,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e: Error) => ({ ok: false, status: 0, statusText: e.message }));
  if (!res.ok) {
    const message = `n8n n'a pas accepté la demande (${res.status || "réseau"} ${res.statusText}). Le workflow est-il activé ?`;
    await db
      .update(routerDualwanJobs)
      .set({ status: "error", result: { status: "error", details: { step: "Webhook", message } }, finishedAt: new Date() })
      .where(eq(routerDualwanJobs.id, job.id));
    return { error: message };
  }
  return { ok: true as const, jobId: job.id };
}

/**
 * DUAL WAN DEPUIS L'AUTO-SETUP — l'admin a choisi son appairage Starlink à
 * l'étape 3, l'étape 4 enchaîne ici dès que le hotspot est posé.
 *
 * Option PAYANTE : le supplément dual WAN doit figurer dans le montant de
 * l'autorisation d'auto-setup (un seul paiement pour toute l'installation).
 * Le superadmin en est exempté, comme pour le reste de l'auto-setup.
 *
 * Le hotspot vient d'être installé, donc le routeur est en uniwan avec tous
 * ses ports dans le bridge : mode « complement », LAN = ce bridge, et le port
 * du second Starlink est sorti du bridge par le workflow.
 */
export async function startDualWanAfterAutoSetup(routerId: string, cas: DualWanForm["cas"]) {
  const session = await getSession();
  const router = await autorise(routerId, "write");
  if (!router) return { error: "Routeur introuvable." };
  if (!starlinkPair(cas)) return { error: "Appairage Starlink inconnu." };

  if (!isSuperAdmin(session?.role)) {
    const auth = session ? await findPaidAuthorization(routerId, session.userId) : null;
    if (!auth || !dualWanPaidFor(getAutoSetupGateConfig(), auth)) {
      return {
        error:
          "L'option Partage de charge n'est pas payée pour ce routeur : reprenez l'étape 3 et réglez le tarif avec l'option.",
      };
    }
  }

  const [bridge] = await getDb()
    .select({ name: bridges.name })
    .from(bridges)
    .where(and(eq(bridges.routerId, routerId), eq(bridges.hotspotEnabled, true)))
    .limit(1);

  return startDualWan(routerId, {
    ...DUALWAN_DEFAULTS,
    cas,
    mode: bridge ? "complement" : "complet",
    lanInterface: bridge?.name ?? "",
    detachWan2FromBridge: true,
    dryRun: false,
  });
}

/** Retire une ligne d'historique (jamais un job en cours : son callback arriverait dans le vide). */
export async function deleteDualWanJob(routerId: string, jobId: string) {
  if (!(await autorise(routerId, "write"))) return { error: "Routeur introuvable." };
  await getDb()
    .delete(routerDualwanJobs)
    .where(and(eq(routerDualwanJobs.id, jobId), eq(routerDualwanJobs.routerId, routerId), ne(routerDualwanJobs.status, "running")));
  return { ok: true as const };
}

/** Vide l'historique terminé du routeur. */
export async function clearDualWanJobs(routerId: string) {
  if (!(await autorise(routerId, "write"))) return { error: "Routeur introuvable." };
  await getDb()
    .delete(routerDualwanJobs)
    .where(and(eq(routerDualwanJobs.routerId, routerId), ne(routerDualwanJobs.status, "running")));
  return { ok: true as const };
}

/**
 * Retire la configuration dual WAN par l'API RouterOS à travers le tunnel (pas
 * de passage par n8n : rien à générer, juste défaire par clé). Journalisé
 * comme un job « removed » pour que l'historique raconte aussi le retour arrière.
 */
export async function removeDualWan(routerId: string, f: { wan2Interface: string; returnWan2ToBridge: string; dryRun?: boolean }) {
  const router = await autorise(routerId, "write");
  if (!router) return { error: "Routeur introuvable." };
  const wan2 = f.wan2Interface.trim() || "E2-WAN-FAI";
  const bridge = f.returnWan2ToBridge.trim();
  for (const v of [wan2, bridge]) if (v && !IDENT.test(v)) return { error: `Nom d'interface invalide : « ${v} ».` };
  let client;
  try {
    client = await connectToRouter(router, 20000);
  } catch (e) {
    return { error: `Routeur injoignable : ${e instanceof Error ? e.message : String(e)}` };
  }
  try {
    const report = await removeDualWanConfig(client, { wan2Interface: wan2, returnWan2ToBridge: bridge || undefined, dryRun: f.dryRun });
    await getDb().insert(routerDualwanJobs).values({
      routerId,
      request: { mode: "retrait", wan2_interface: wan2, return_to_bridge: bridge || null, dry_run: Boolean(f.dryRun) },
      status: f.dryRun ? "removed_dry_run" : "removed",
      result: { status: "removed", details: report },
      finishedAt: new Date(),
    });
    return { ok: true as const, report };
  } catch (e) {
    return { error: `Retrait interrompu : ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    client.close();
  }
}
