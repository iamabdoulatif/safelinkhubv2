"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { eq, and, desc } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users, vouchers, packages } from "@/lib/db/schema";
import { getSession, requireCapability } from "@/lib/auth/session";
import { provisionVouchers } from "@/lib/vouchers/provision";

export type AgentWithStats = {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  salesCount: number;
  revenueCents: number;
  commissionCents: number;
};

/**
 * Agents have no separate table — they're just /admin/users rows with
 * role="agent". A sale is a voucher tagged with agentId, so each agent's
 * stats are derived by joining their vouchers to the package that was sold
 * (for price/commission) rather than duplicating that data anywhere.
 */
export async function listAgentsWithStats(): Promise<AgentWithStats[]> {
  const session = await getSession();
  if (!session) return [];

  const db = getDb();
  const agentRows = await db
    .select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt })
    .from(users)
    .where(and(eq(users.orgId, session.orgId), eq(users.role, "agent")))
    .orderBy(desc(users.createdAt));

  if (agentRows.length === 0) return [];

  const saleRows = await db
    .select({
      agentId: vouchers.agentId,
      priceCents: packages.priceCents,
      commissionCents: packages.commissionCents,
    })
    .from(vouchers)
    .innerJoin(packages, eq(vouchers.packageId, packages.id))
    .where(eq(vouchers.orgId, session.orgId));

  const statsByAgent = new Map<string, { salesCount: number; revenueCents: number; commissionCents: number }>();
  for (const row of saleRows) {
    if (!row.agentId) continue;
    const current = statsByAgent.get(row.agentId) ?? {
      salesCount: 0,
      revenueCents: 0,
      commissionCents: 0,
    };
    current.salesCount += 1;
    current.revenueCents += row.priceCents;
    current.commissionCents += row.commissionCents;
    statsByAgent.set(row.agentId, current);
  }

  return agentRows.map((agent) => ({
    ...agent,
    ...(statsByAgent.get(agent.id) ?? { salesCount: 0, revenueCents: 0, commissionCents: 0 }),
  }));
}

export async function createAgent(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("members");
  if (!session) return { error: "Not authenticated." };

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name || !email || !password) {
    return { error: "Le nom, l'email et le mot de passe sont requis." };
  }
  if (password.length < 8) {
    return { error: "Le mot de passe doit contenir au moins 8 caractères." };
  }

  const db = getDb();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    return { error: "Un compte avec cet email existe déjà." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await db.insert(users).values({
    orgId: session.orgId,
    name,
    email,
    passwordHash,
    role: "agent",
  });

  revalidatePath("/admin/agent");
  return { success: true };
}

export async function deleteAgent(agentId: string) {
  const session = await requireCapability("members");
  if (!session) return { error: "Not authenticated." };

  const db = getDb();
  const [agent] = await db
    .select({ orgId: users.orgId, role: users.role })
    .from(users)
    .where(eq(users.id, agentId))
    .limit(1);
  if (!agent || agent.orgId !== session.orgId || agent.role !== "agent") {
    return { error: "Agent not found." };
  }

  await db.delete(users).where(eq(users.id, agentId));

  revalidatePath("/admin/agent");
  return { success: true };
}

/**
 * Vente au comptoir : l'agent encaisse des espèces contre un code. Le ticket est
 * d'abord créé sur le MikroTik de la zone ; la vente et l'encaissement ne sont
 * enregistrés que si le routeur l'a accepté.
 */
export async function sellPackageAsAgent(_prevState: unknown, formData: FormData) {
  const session = await requireCapability("tickets");
  if (!session) return { error: "Votre rôle ne permet pas de vendre des tickets." };

  const agentId = String(formData.get("agentId") ?? "");
  const packageId = String(formData.get("packageId") ?? "");
  const routerId = String(formData.get("routerId") ?? "");

  if (!agentId || !packageId) return { error: "Sélectionnez un agent et un forfait." };
  if (!routerId) return { error: "Choisissez la zone Wi-Fi du client." };

  const [agent] = await getDb()
    .select({ id: users.id, name: users.name, orgId: users.orgId, role: users.role })
    .from(users)
    .where(eq(users.id, agentId))
    .limit(1);
  if (!agent || agent.orgId !== session.orgId || agent.role !== "agent") {
    return { error: "Agent introuvable." };
  }

  let result: Awaited<ReturnType<typeof provisionVouchers>>;
  try {
    result = await provisionVouchers(session, {
      packageId,
      routerIds: [routerId],
      quantity: 1,
      note: `Vendu en espèces par ${agent.name}`,
      sale: { agentId: agent.id, agentName: agent.name },
    });
  } catch (e) {
    console.error("[vente-agent] échec", e);
    return { error: "Le ticket n'a pas pu être créé. Aucune vente n'est enregistrée. N'encaissez pas et réessayez." };
  }
  if ("error" in result) return { error: result.error };

  const [code] = result.created;
  if (!code) {
    console.error("[vente-agent] ticket non créé :", result.routerErrors.join(" ; "));
    return {
      error: `Le routeur de la zone « ${result.routerNames[0]} » n'a pas créé le ticket : il est peut-être hors ligne. Aucune vente n'est enregistrée. N'encaissez pas et réessayez quand il sera en ligne.`,
    };
  }

  revalidatePath("/admin/agent");
  revalidatePath("/admin/float");
  revalidatePath("/admin/sales");
  revalidatePath("/admin/vouchers");
  return {
    success: true,
    voucherCode: code,
    packageName: result.pkg.name,
    priceCents: result.pkg.priceCents,
    zoneName: result.routerNames[0],
  };
}
