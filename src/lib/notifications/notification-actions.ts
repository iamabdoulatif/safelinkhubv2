"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { sendOrgSms } from "@/lib/sms/send";
import { sendWhatsappCloud } from "./whatsapp-broadcast";
import { getNotificationPrefs, isWhatsappAlertsAvailable } from "./notification-delivery";
import { parseNotificationForm } from "./notification-prefs";

const PAGE = "/admin/settings/notifications";
const back = (q: Record<string, string>): never => redirect(`${PAGE}?${new URLSearchParams(q)}`);

/** Enregistre les cases alertes × canaux et le numéro d'alerte (capacité « settings »). */
export async function saveNotificationPrefs(formData: FormData): Promise<void> {
  const session = await requireCapability("settings");
  if (!session) back({ error: "Seuls les administrateurs peuvent modifier les notifications." });
  const { prefs, error } = parseNotificationForm(formData);
  if (error) back({ error });
  await getDb()
    .update(organizations)
    .set({ notificationPrefs: { ...prefs, alerts: { ...prefs.alerts } } })
    .where(eq(organizations.id, session!.orgId));
  revalidatePath(PAGE);
  back({ saved: "1" });
}

/** Envoie un message d'essai au numéro d'alerte enregistré, par SMS et WhatsApp si disponibles. */
export async function sendTestAlert(): Promise<void> {
  const session = await requireCapability("settings");
  if (!session) back({ error: "Seuls les administrateurs peuvent envoyer un essai." });
  const { phone } = await getNotificationPrefs(session!.orgId);
  if (!phone) back({ error: "Enregistrez d'abord le numéro qui recevra les alertes." });
  const text = "SafeLinkHub : message d'essai. Vos alertes arriveront sur ce numéro.";
  const sms = await sendOrgSms({ orgId: session!.orgId, to: phone!, content: text }).catch(() => ({ ok: false, error: "envoi impossible" }));
  const parts = [sms.ok ? "SMS envoyé" : `SMS non envoyé (${sms.error ?? "erreur"})`];
  if (isWhatsappAlertsAvailable()) {
    const wa = await sendWhatsappCloud(phone!, text);
    parts.push(wa.ok ? "WhatsApp envoyé" : `WhatsApp non envoyé (${wa.error ?? "erreur"})`);
  }
  back({ test: parts.join(" · ") });
}
