"use server";

import { connect } from "node:net";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { routerPortForwards } from "@/lib/db/schema";
import { getRouterForOrg } from "@/lib/org/member-sites";
import { listRouterServices } from "./router-services";

const TIMEOUT_MS = 6_000;

const tcpAnswers = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port });
    const end = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(TIMEOUT_MS, () => end(false));
    socket.once("connect", () => end(true));
    socket.once("error", () => end(false));
  });

/** 502 à 504 : le relais répond, pas le routeur derrière. Toute autre réponse vient bien de lui. */
const webAnswers = (url: string) =>
  fetch(url, { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
    (r) => r.status < 502 || r.status > 504,
    () => false,
  );

/**
 * Frappe à chaque porte ouverte, de l'extérieur, comme le ferait le client.
 * Lecture seule ; les adresses viennent de la base, jamais de l'appelant.
 */
export async function checkRouterServices(routerId: string) {
  const session = await getSession();
  if (!session) return { error: "Reconnectez-vous." };
  const router = await getRouterForOrg(routerId, session);
  if (!router) return { error: "Routeur introuvable." };
  const forwards = await getDb()
    .select()
    .from(routerPortForwards)
    .where(and(eq(routerPortForwards.routerId, router.id), eq(routerPortForwards.status, "active")));
  const services = await listRouterServices(router, forwards);
  const answers = await Promise.all(
    services.filter((s) => s.address).map(async (s) => {
      if (s.url) return [s.id, await webAnswers(s.url)] as const;
      const [host, port] = s.address!.split(":");
      return [s.id, await tcpAnswers(host, Number(port))] as const;
    }),
  );
  return { at: Date.now(), answers: Object.fromEntries(answers) as Record<string, boolean> };
}
