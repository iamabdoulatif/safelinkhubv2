// Lecture des préférences de notification d'une org et envoi des canaux
// « en plus de l'e-mail » (SMS, WhatsApp). Module serveur uniquement.
// Best-effort partout : une alerte ratée ne bloque jamais le flux qui l'émet.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { sendOrgSms } from "@/lib/sms/send";
import { sendWhatsappCloud } from "./whatsapp-broadcast";
import { normalizeNotificationPrefs, type AlertKey, type NotificationPrefs } from "./notification-prefs";

export async function getNotificationPrefs(orgId: string): Promise<NotificationPrefs> {
  try {
    const [row] = await getDb()
      .select({ prefs: organizations.notificationPrefs })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    return normalizeNotificationPrefs(row?.prefs);
  } catch {
    return normalizeNotificationPrefs(null); // en cas de doute : l'e-mail, comme avant
  }
}

/** L'org veut-elle l'e-mail pour cette alerte ? (oui par défaut) */
export async function wantsAlertEmail(orgId: string, alert: AlertKey): Promise<boolean> {
  return (await getNotificationPrefs(orgId)).alerts[alert].email;
}

/** WhatsApp n'est proposé que si l'API WhatsApp Cloud de la plateforme est configurée. */
export function isWhatsappAlertsAvailable(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
}

/** Envoie le texte court de l'alerte par SMS (passerelle de l'org) et/ou WhatsApp, selon les préférences. */
export async function sendAlertExtras(orgId: string, alert: AlertKey, text: string): Promise<void> {
  try {
    const prefs = await getNotificationPrefs(orgId);
    const want = prefs.alerts[alert];
    if (!prefs.phone || (!want.sms && !want.whatsapp)) return;
    const phone = prefs.phone;
    await Promise.all([
      want.sms ? sendOrgSms({ orgId, to: phone, content: text }).catch(() => null) : null,
      want.whatsapp && isWhatsappAlertsAvailable() ? sendWhatsappCloud(phone, text).catch(() => null) : null,
    ]);
  } catch {
    // best-effort
  }
}
