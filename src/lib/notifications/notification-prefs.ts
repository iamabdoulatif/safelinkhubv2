// Préférences de notification d'une organisation — partie PURE (aucun import
// de base) : catalogue des alertes, des canaux, normalisation et lecture du
// formulaire. Stockées en JSON dans organizations.notification_prefs.

export const ALERTS = [
  {
    key: "router_offline",
    label: "Routeur hors ligne",
    hint: "Un MikroTik perd sa liaison à SafeLinkHub (tunnel coupé, plus d'Internet, coupure de courant).",
  },
  {
    key: "portal_repaired",
    label: "Portail captif relancé",
    hint: "SafeLinkHub a relancé automatiquement un portail qui ne s'affichait plus chez vos clients.",
  },
  {
    key: "ticket_request",
    label: "Demande de ticket",
    hint: "Un client a perdu son ticket ou le voit refusé, et demande votre accord depuis le portail.",
  },
  {
    key: "conversion_drop",
    label: "Paiements en baisse",
    hint: "Rapport du matin quand trop peu des commandes de la veille ont abouti au paiement.",
  },
  {
    key: "payouts",
    label: "Retraits de gains",
    hint: "Retrait programmé, en vérification, versé, échoué ou refusé.",
    /** L'e-mail protège vos gains (« annulez si ce n'est pas vous ») : il ne se coupe pas. */
    emailLocked: true,
  },
] as const;

export type AlertKey = (typeof ALERTS)[number]["key"];

export const CHANNELS = [
  { key: "email", label: "E-mail" },
  { key: "sms", label: "SMS" },
  { key: "whatsapp", label: "WhatsApp" },
] as const;

export type Channel = (typeof CHANNELS)[number]["key"];

export type NotificationPrefs = {
  alerts: Record<AlertKey, Record<Channel, boolean>>;
  /** Numéro des alertes SMS/WhatsApp, international en chiffres (ex. 2250700000000). */
  phone: string | null;
};

const isLocked = (a: AlertKey) => ALERTS.some((x) => x.key === a && "emailLocked" in x && x.emailLocked);

/** JSON stocké (ou null) → préférences complètes. Défaut : e-mail seul, comme avant. */
export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const src = (raw && typeof raw === "object" ? raw : {}) as {
    alerts?: Record<string, Record<string, unknown>>;
    phone?: unknown;
  };
  const alerts = {} as NotificationPrefs["alerts"];
  for (const { key } of ALERTS) {
    const a = src.alerts?.[key] ?? {};
    alerts[key] = {
      email: isLocked(key) || a.email !== false,
      sms: a.sms === true,
      whatsapp: a.whatsapp === true,
    };
  }
  return { alerts, phone: normalizeAlertPhone(src.phone) };
}

/** « +225 07 00 00 00 00 » → « 2250700000000 » ; null si pas un numéro international plausible. */
export function normalizeAlertPhone(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const digits = v.replace(/\D/g, "").replace(/^00/, "");
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** Cases cochées `alerte:canal` + champ `phone` → préférences. */
export function parseNotificationForm(fd: FormData): { prefs: NotificationPrefs; error?: string } {
  const alerts = {} as NotificationPrefs["alerts"];
  for (const { key } of ALERTS) {
    alerts[key] = {
      email: isLocked(key) || fd.get(`${key}:email`) === "on",
      sms: fd.get(`${key}:sms`) === "on",
      whatsapp: fd.get(`${key}:whatsapp`) === "on",
    };
  }
  const rawPhone = String(fd.get("phone") ?? "").trim();
  const phone = normalizeAlertPhone(rawPhone);
  const prefs = { alerts, phone };
  if (rawPhone && !phone) return { prefs, error: "Numéro invalide : indiquez-le avec l'indicatif du pays (ex. +225 07 00 00 00 00)." };
  const needsPhone = ALERTS.some(({ key }) => alerts[key].sms || alerts[key].whatsapp);
  if (needsPhone && !phone) return { prefs, error: "Indiquez le numéro qui recevra les alertes SMS ou WhatsApp." };
  return { prefs };
}

/**
 * Texte d'alerte → paramètre {{1}} du modèle WhatsApp. Le modèle porte déjà
 * « SafeLinkHub » ; Meta refuse dans un paramètre les retours à la ligne, les
 * tabulations et plus de 4 espaces d'affilée.
 */
export function toWhatsappAlertParam(text: string): string {
  return text
    .replace(/^\s*SafeLinkHub\s*[:—–-]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}
