"use server";

// Réglage « Appareils par code » (organizations.devicesPerVoucher) : le fixer,
// et le POUSSER sur le parc, un routeur ou un forfait (shared-users des profils
// vendables des routeurs en ligne). Cf. [[mikhmon-shared-users-profile-lever]].
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { organizations, packages, routers } from "@/lib/db/schema";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { forfaitProfiles } from "@/lib/mikrotik/package-voucher-profile";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import {
  clampDevicesPerVoucher,
  profileTakesDevicesPerVoucher,
} from "@/lib/mikrotik/voucher-profiles";

export type SetDevicesResult = { error: string } | { success: true; value: number };

/** Enregistre le nombre d'appareils par code pour l'org (clampé [1,100]). */
export async function setDevicesPerVoucher(value: number): Promise<SetDevicesResult> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const n = clampDevicesPerVoucher(value);
  const db = getDb();
  await db
    .update(organizations)
    .set({ devicesPerVoucher: n })
    .where(eq(organizations.id, session.orgId));
  revalidatePath("/admin/packages");
  return { success: true, value: n };
}

/** `devices` null = valeur non numérique sur le routeur (ex. « unlimited »). */
export type RouterForfait = { name: string; devices: number | null };

/**
 * Forfaits réellement posés sur un routeur, avec leur réglage actuel. Beaucoup
 * de routeurs ont des profils créés dans MikHmon, absents de la page Forfaits.
 */
export async function listRouterForfaits(
  routerId: string,
): Promise<{ error: string } | { forfaits: RouterForfait[] }> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const [router] = await getDb()
    .select()
    .from(routers)
    .where(
      and(
        eq(routers.id, routerId),
        eq(routers.orgId, session.orgId),
        await scopeRoutersClause(session),
      ),
    )
    .limit(1);
  if (!router) return { error: "Routeur introuvable." };
  try {
    const client = await connectToRouter(router, 12000);
    try {
      const profiles = await client.talk(
        ["/ip/hotspot/user/profile/print", "=.proplist=name,shared-users"],
        12000,
      );
      return {
        forfaits: profiles
          .filter((p) => p.name && profileTakesDevicesPerVoucher(p.name))
          .map((p) => ({ name: p.name, devices: Number(p["shared-users"]) || null })),
      };
    } finally {
      client.close();
    }
  } catch {
    return { error: "Routeur injoignable." };
  }
}

export type ApplyFleetResult =
  | { error: string }
  | {
      success: true;
      value: number;
      routersUpdated: number;
      profilesUpdated: number;
      offline: number;
      failed: { router: string; error: string }[];
    };

/**
 * Applique `value` appareils par code : à tout le parc, à un routeur, à un
 * forfait, ou à un forfait d'un routeur. Enregistre (pour l'auto-setup et les
 * profils créés à la vente) puis pose shared-users sur les routeurs joignables.
 * Le dernier réglage appliqué l'emporte : tout le parc efface les réglages
 * particuliers, un routeur entier efface ceux de ses forfaits.
 * ponytail: synchrone ; passer en job (routerRestoreJobs) si un jour un parc
 * dépasse la fenêtre Cloudflare ~100 s (ici ≤ quelques dizaines de routeurs).
 */
export async function applyDevicesPerVoucher(target: {
  value: number;
  routerId?: string;
  /** Absent = tous les forfaits. */
  forfaits?: string[];
}): Promise<ApplyFleetResult> {
  const session = await requireCapability("routers");
  if (!session) return { error: "Non authentifié." };
  const n = clampDevicesPerVoucher(target.value);
  const { routerId, forfaits } = target;
  if (
    forfaits &&
    (forfaits.length === 0 ||
      forfaits.length > 100 ||
      forfaits.some((f) => typeof f !== "string" || !f || f.length > 100))
  ) {
    return { error: "Choisissez au moins un forfait." };
  }
  const db = getDb();

  let rows = await db
    .select()
    .from(routers)
    .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)));
  if (routerId) rows = rows.filter((r) => r.id === routerId);

  if (rows.length === 0) return { error: "Routeur introuvable." };

  // Profils visés sur chaque routeur quand des forfaits précis sont choisis. Un
  // routeur sans forfait à lui vend les forfaits globaux (routerId null) ; un
  // nom inconnu de la page Forfaits est celui d'un profil du routeur.
  const profilesOf = new Map<string, string[]>();
  if (forfaits) {
    const orgPackages = await db
      .select({
        name: packages.name,
        durationValue: packages.durationValue,
        durationUnit: packages.durationUnit,
        routerId: packages.routerId,
      })
      .from(packages)
      .where(eq(packages.orgId, session.orgId));
    for (const r of rows) {
      const own = orgPackages.filter((p) => p.routerId === r.id);
      const list = own.length > 0 ? own : orgPackages.filter((p) => p.routerId === null);
      profilesOf.set(
        r.id,
        forfaits.flatMap((f) => {
          const names = forfaitProfiles(f, list);
          return names.length > 0 ? names : [f];
        }),
      );
    }
  }

  if (!routerId && !forfaits) {
    await db
      .update(organizations)
      .set({ devicesPerVoucher: n })
      .where(eq(organizations.id, session.orgId));
  }
  await Promise.all(
    rows.map((r) => {
      const devicesPerProfile = forfaits
        ? {
            ...r.devicesPerProfile,
            ...Object.fromEntries((profilesOf.get(r.id) ?? []).map((name) => [name, n])),
          }
        : routerId
          ? { "*": n }
          : null;
      return db.update(routers).set({ devicesPerProfile }).where(eq(routers.id, r.id));
    }),
  );
  revalidatePath("/admin/packages");

  // Un routeur choisi exprès est toujours tenté, même noté hors ligne.
  const online = routerId ? rows : rows.filter((r) => r.status === "online");
  const offline = rows.length - online.length;

  const settled = await Promise.allSettled(
    online.map(async (router) => {
      const only = profilesOf.get(router.id);
      const client = await connectToRouter(router, 12000);
      try {
        const profiles = await client.talk(
          ["/ip/hotspot/user/profile/print", "=.proplist=.id,name"],
          12000,
        );
        let profilesUpdated = 0;
        for (const p of profiles) {
          const name = p.name;
          const id = p[".id"];
          if (!name || !id || !profileTakesDevicesPerVoucher(name)) continue;
          if (only && !only.includes(name)) continue;
          await client.talk(
            ["/ip/hotspot/user/profile/set", `=numbers=${id}`, `=shared-users=${n}`],
            12000,
          );
          profilesUpdated++;
        }
        return { router: router.name, profilesUpdated };
      } finally {
        client.close();
      }
    }),
  );

  let routersUpdated = 0;
  let profilesUpdated = 0;
  const failed: { router: string; error: string }[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      if (r.value.profilesUpdated > 0) routersUpdated++;
      profilesUpdated += r.value.profilesUpdated;
    } else {
      failed.push({
        router: online[i]?.name ?? "?",
        error: r.reason instanceof Error ? r.reason.message : "Erreur routeur.",
      });
    }
  });

  return { success: true, value: n, routersUpdated, profilesUpdated, offline, failed };
}
