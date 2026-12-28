import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { floatTransactions, packages, vouchers, voucherRouters, routers } from "@/lib/db/schema";
import type { SessionPayload } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import type { RouterOSClient } from "@/lib/mikrotik/client";
import {
  packageProfileName,
  voucherProfileForPackage,
  SUPPORTED_PROFILE_DURATIONS,
} from "@/lib/mikrotik/package-voucher-profile";
import { ensureVoucherProfileOnRouter } from "@/lib/mikrotik/voucher-profile-provision";
import { dataCapWords } from "@/lib/mikrotik/voucher-data-cap";
import { getOrgDevicesPerVoucher } from "@/lib/org/devices-per-voucher";
import { devicesForProfile } from "@/lib/org/devices-rules";
import { batchComment, ticketPrefix } from "./batch";
import { randomAccessCode as randomCode } from "@/lib/access-code";

/**
 * Crée les tickets sur les MikroTik choisis, puis en base ceux qui existent
 * vraiment sur au moins un routeur. Partagé par la génération de lots et la
 * vente par un agent (`sale`, qui ajoute l'encaissement).
 *
 * PAS de "use server" ici : l'appelant doit avoir vérifié la capacité
 * « tickets » de la session. Le périmètre de sites, lui, est appliqué ici.
 */
export async function provisionVouchers(
  session: SessionPayload,
  {
    packageId,
    routerIds,
    quantity,
    note,
    typedPrefix,
    sale,
  }: {
    packageId: string;
    routerIds: string[];
    quantity: number;
    note: string | null;
    typedPrefix?: string;
    sale?: { agentId: string; agentName: string };
  },
) {
  const db = getDb();
  const [pkg] = await db
    .select({
      id: packages.id,
      routerId: packages.routerId,
      name: packages.name,
      active: packages.active,
      durationValue: packages.durationValue,
      durationUnit: packages.durationUnit,
      priceCents: packages.priceCents,
      dataCapMb: packages.dataCapMb,
    })
    .from(packages)
    .where(and(eq(packages.id, packageId), eq(packages.orgId, session.orgId)))
    .limit(1);

  if (!pkg) return { error: "Forfait introuvable." };
  if (!pkg.active) return { error: "Ce forfait est désactivé." };
  if (sale && pkg.routerId && routerIds.some((id) => id !== pkg.routerId)) {
    return { error: "Ce forfait n'est pas proposé sur cette zone." };
  }
  // Sans préfixe saisi : celui de la durée (1j, 3j, 1s…), comme au guichet.
  const prefix = typedPrefix || ticketPrefix(pkg);

  const profileName = packageProfileName(pkg.durationValue, pkg.durationUnit);
  if (!profileName) {
    return {
      error: `La durée du forfait « ${pkg.name} » ne correspond à aucun profil hotspot du routeur. Durées supportées : ${SUPPORTED_PROFILE_DURATIONS}.`,
    };
  }

  const orgRouters = await db
    .select()
    .from(routers)
    .where(and(inArray(routers.id, routerIds), eq(routers.orgId, session.orgId), await scopeRoutersClause(session)));
  if (orgRouters.length === 0) return { error: "Routeur introuvable." };

  // Codes uniques dans le lot (préfixe inclus), puis on écarte ceux déjà en
  // base (username unique globalement) pour ne pas faire échouer l'insert.
  const withPrefix = () => `${prefix}${randomCode()}`;
  const batch = new Set<string>();
  while (batch.size < quantity) batch.add(withPrefix());
  let codeList = [...batch];
  const clash = await db
    .select({ username: vouchers.username })
    .from(vouchers)
    .where(inArray(vouchers.username, codeList));
  const taken = new Set(clash.map((r) => r.username));
  codeList = codeList.map((c) => {
    let candidate = c;
    while (taken.has(candidate)) candidate = withPrefix();
    taken.add(candidate);
    return candidate;
  });

  const voucherProfile = voucherProfileForPackage(
    pkg.durationValue,
    pkg.durationUnit,
    pkg.priceCents,
  );
  const orgDevices = await getOrgDevicesPerVoucher(session.orgId);
  const batchCode = batchComment(note);

  // Pour chaque code, l'ensemble des routeurs où il a été RÉELLEMENT créé.
  const createdOn = new Map<string, string[]>();
  const routerErrors: string[] = [];

  for (const router of orgRouters) {
    let client: RouterOSClient;
    try {
      client = await connectToRouter(router);
    } catch (e) {
      routerErrors.push(
        `${router.name} injoignable : ${e instanceof Error ? e.message : "connexion échouée"}`,
      );
      continue; // on tente les autres routeurs
    }
    try {
      if (voucherProfile) {
        await ensureVoucherProfileOnRouter(client, {
          ...voucherProfile,
          sharedUsers: devicesForProfile(router.devicesPerProfile, profileName, orgDevices),
        });
      }
      for (const code of codeList) {
        try {
          const exists = await client
            .talk(["/ip/hotspot/user/print", `?name=${code}`])
            .catch(() => []);
          // Vente : un code déjà présent appartient à quelqu'un d'autre.
          if (sale && exists.length > 0) throw new Error("code déjà utilisé sur ce routeur");
          if (exists.length === 0) {
            await client.talk([
              "/ip/hotspot/user/add",
              `=name=${code}`,
              `=password=${code}`,
              `=profile=${profileName}`,
              // Lot visible dans MikHmon ; préfixe « vc » requis par le on-login (batch.ts).
              `=comment=${batchCode}`,
              // Plafond de volume du forfait, s'il en a un (rien émis sinon).
              ...dataCapWords(pkg.dataCapMb),
            ]);
          }
          const list = createdOn.get(code) ?? [];
          list.push(router.id);
          createdOn.set(code, list);
        } catch (e) {
          routerErrors.push(
            `${router.name} / ${code} : ${e instanceof Error ? e.message : "échec"}`,
          );
          break; // routeur en échec : on passe au suivant
        }
      }
    } finally {
      client.close();
    }
  }

  // N'enregistre que les codes créés sur au moins un routeur.
  const created = codeList.filter((c) => (createdOn.get(c)?.length ?? 0) > 0);
  if (created.length > 0) {
    // On pré-génère les UUID des vouchers pour construire les liens de zone
    // sans dépendre d'un RETURNING, puis une transaction exécute les deux
    // INSERT de façon atomique.
    const voucherRows = created.map((code) => ({
      id: randomUUID(),
      orgId: session.orgId,
      username: code,
      packageId: pkg.id,
      routerId: createdOn.get(code)![0], // routeur principal
      profileName,
      status: "PROVISIONED" as const,
      agentId: sale?.agentId,
      useCase: sale ? "Agent / POS" : "Batch Create",
      note,
      batchCode,
    }));

    const links = voucherRows.flatMap((v) =>
      (createdOn.get(v.username) ?? []).map((routerId) => ({
        orgId: session.orgId,
        voucherId: v.id,
        routerId,
        profileName,
        status: "PROVISIONED" as const,
      })),
    );

    await db.transaction(async (tx) => {
      await tx.insert(vouchers).values(voucherRows);
      await tx.insert(voucherRouters).values(links);
      // Même transaction : jamais d'encaissement sans ticket, ni l'inverse.
      if (sale) {
        await tx.insert(floatTransactions).values(
          created.map((code) => ({
            orgId: session.orgId,
            type: "deposit",
            amountCents: pkg.priceCents,
            note: `Vente "${pkg.name}" par l'agent ${sale.agentName} (voucher ${code})`,
            createdBy: session.userId,
          })),
        );
      }
    });
  }

  return { created, batchCode, routerErrors, routerNames: orgRouters.map((r) => r.name), pkg };
}
