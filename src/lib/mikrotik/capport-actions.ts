"use server";

import { getSession, isSuperAdmin } from "@/lib/auth/session";
import { getRouterForOrg } from "@/lib/org/member-sites";
import { connectToRouter } from "./router-sync";
import type { RouterOSClient } from "./client";
import {
  CAPPORT_COMMENT,
  CAPPORT_OPTION,
  buildCapportDisablePlan,
  buildCapportEnablePlan,
  capportActive,
  capportHub,
  networkOf,
  type CapportState,
  type CapportStep,
} from "./capport";

// Fenêtre Wi-Fi Android dans Chrome (capport, voir capport.ts). Réservé au
// superadmin : c'est un pilote, et l'API côté VPS est partagée par tout le parc.

const TAGGED_PATHS = ["/ip/firewall/nat", "/ip/dns/static", "/ip/hotspot/walled-garden/ip"];

async function lireEtat(client: RouterOSClient, hub: string): Promise<CapportState & { v7: boolean }> {
  const t = (words: string[]) => client.talk(words, 15000).catch(() => [] as Record<string, string>[]);
  const version = (await t(["/system/resource/print", "=.proplist=version"]))[0]?.version ?? "";
  const hotspots = await t(["/ip/hotspot/print", "=.proplist=interface"]);
  const ifaces = new Set(hotspots.map((h) => h.interface).filter(Boolean));
  const addresses = await t(["/ip/address/print", "=.proplist=address,interface"]);
  const hotspotNets = new Set(
    addresses.filter((a) => ifaces.has(a.interface)).map((a) => networkOf(a.address ?? "")).filter(Boolean),
  );
  const networks = (await t(["/ip/dhcp-server/network/print", "=.proplist=.id,address,dhcp-option"]))
    .filter((n) => hotspotNets.has(n.address))
    .map((n) => ({ id: n[".id"]!, address: n.address!, dhcpOption: n["dhcp-option"] ?? "" }));
  const option = (await t(["/ip/dhcp-server/option/print", "=.proplist=.id,name"])).find((o) => o.name === CAPPORT_OPTION);
  const tagged = [];
  for (const path of TAGGED_PATHS) {
    for (const row of await t([`${path}/print`, "=.proplist=.id,comment,dynamic"])) {
      if (row.comment === CAPPORT_COMMENT && row.dynamic !== "true") tagged.push({ path, id: row[".id"]! });
    }
  }
  return { hub, optionId: option?.[".id"] ?? null, networks, tagged, v7: /^7\./.test(version) };
}

async function executer(client: RouterOSClient, steps: CapportStep[]) {
  const faits: string[] = [];
  const echecs: string[] = [];
  for (const step of steps) {
    try {
      await client.talk(step.words, 20000);
      faits.push(step.label);
    } catch (err) {
      echecs.push(`${step.label} : ${err instanceof Error ? err.message : "erreur"}`);
    }
  }
  return { faits, echecs };
}

async function avecRouteur<T>(
  routerId: string,
  fn: (client: RouterOSClient, etat: Awaited<ReturnType<typeof lireEtat>>) => Promise<T>,
) {
  const session = await getSession();
  const router = session && isSuperAdmin(session.role) ? await getRouterForOrg(routerId, session) : null;
  if (!router) return { allowed: false as const };
  const hub = capportHub(router.tunnelIp);
  if (!hub) return { error: "Routeur hors tunnel géré (10.66 / 10.67) : l'API capport n'y est pas joignable." };
  let client: RouterOSClient;
  try {
    client = await connectToRouter(router, 15000);
  } catch (err) {
    return { error: `Routeur injoignable${err instanceof Error ? ` : ${err.message}` : ""} (doit être en ligne).` };
  }
  try {
    return await fn(client, await lireEtat(client, hub));
  } finally {
    client.close();
  }
}

export async function readCapport(routerId: string) {
  return avecRouteur(routerId, async (_c, etat) => ({
    success: true as const,
    active: capportActive(etat),
    partial: !capportActive(etat) && (etat.tagged.length > 0 || Boolean(etat.optionId)),
    v7: etat.v7,
    networks: etat.networks.map((n) => n.address),
  }));
}

export async function enableCapport(routerId: string) {
  return avecRouteur(routerId, async (client, etat) => {
    if (!etat.v7) return { error: "RouterOS 7 requis (pilote validé en 7.23)." };
    if (etat.networks.length === 0) return { error: "Aucun réseau DHCP du hotspot trouvé : rien à poser." };
    const { faits, echecs } = await executer(client, buildCapportEnablePlan(etat));
    return { success: true as const, faits, echecs, active: capportActive(await lireEtat(client, etat.hub)) };
  });
}

export async function disableCapport(routerId: string) {
  return avecRouteur(routerId, async (client, etat) => {
    const { faits, echecs } = await executer(client, buildCapportDisablePlan(etat));
    return { success: true as const, faits, echecs, active: capportActive(await lireEtat(client, etat.hub)) };
  });
}
