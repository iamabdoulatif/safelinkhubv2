"use server";

import { revalidatePath } from "next/cache";
import { eq, desc } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, supportTickets } from "@/lib/db/schema";
import { getSession, isSuperAdmin } from "@/lib/auth/session";

export async function listSupportTickets() {
  const session = await getSession();
  if (!session) return [];

  // L'équipe (superadmin) voit les demandes de TOUTES les organisations : sans
  // cela, un bug signalé par un opérateur n'arrivait chez personne.
  return getDb()
    .select({
      id: supportTickets.id,
      subject: supportTickets.subject,
      message: supportTickets.message,
      status: supportTickets.status,
      createdAt: supportTickets.createdAt,
      orgName: organizations.name,
    })
    .from(supportTickets)
    .innerJoin(organizations, eq(organizations.id, supportTickets.orgId))
    .where(isSuperAdmin(session.role) ? undefined : eq(supportTickets.orgId, session.orgId))
    .orderBy(desc(supportTickets.createdAt))
    .limit(200);
}

/** L'équipe clôt (ou rouvre) une demande. */
export async function setSupportTicketStatus(id: string, status: "open" | "resolved") {
  const session = await getSession();
  if (!session || !isSuperAdmin(session.role)) return { error: "Réservé à l'équipe SafeLinkHub." };
  if (status !== "open" && status !== "resolved") return { error: "Statut inconnu." };
  await getDb().update(supportTickets).set({ status }).where(eq(supportTickets.id, id));
  revalidatePath("/admin/support");
  return { success: true };
}

export async function createSupportTicket(_prevState: unknown, formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const subject = String(formData.get("subject") ?? "").trim();
  const message = String(formData.get("message") ?? "").trim();

  if (!subject || !message) {
    return { error: "Le sujet et le message sont requis." };
  }

  const db = getDb();
  await db.insert(supportTickets).values({
    orgId: session.orgId,
    subject,
    message,
    createdBy: session.userId,
  });

  revalidatePath("/admin/support");
  return { success: true };
}
