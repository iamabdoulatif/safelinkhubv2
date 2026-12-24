/**
 * La synchro de fond des pages Routeurs (LiveSync). Une route et non une action
 * serveur : le navigateur n'exécute qu'une action à la fois, et une synchro du
 * parc a duré 125 s en production, pendant lesquelles chaque bouton de la page
 * attendait son tour. Session et périmètre sont vérifiés par les fonctions.
 */
import { NextResponse } from "next/server";
import { refreshFleetStats, refreshRouterStats } from "@/lib/mikrotik/actions";

export const maxDuration = 120;

export async function POST(request: Request) {
  const routerId = (await request.json().catch(() => null))?.routerId;
  const res = typeof routerId === "string" ? await refreshRouterStats(routerId) : await refreshFleetStats();
  return NextResponse.json({ ok: "success" in res });
}
