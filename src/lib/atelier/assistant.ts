// Assistant de configuration : ce qui se vérifie et se compare AVANT d'écrire
// sur un routeur. Fonctions pures, testées ; les écrans ne font qu'afficher.
import type { AutoSetupOffer } from "@/lib/billing/auto-setup-gate-config";
import { computeSubnetInfo } from "@/lib/net/subnet";
import { remoteAccessPriceFcfa, serviceLabel, periodLabel, type RemoteAccessService } from "@/lib/billing/remote-access-gate-config";
import type { BillingPeriod } from "@/lib/mikrotik/billing-plans";
import { buildCustomDurationCode, buildCustomProfileLabel, buildCustomProfileName, buildVoucherProfile, type DurationUnit } from "@/lib/mikrotik/voucher-profiles";
import { starlinkPair, type DualWanForm } from "@/lib/mikrotik/dualwan-defaults";

export type ConfigType = "hotspot" | "mobileMoney" | "vpn" | "multiwan" | "enterpriseWifi" | "vlan";
/** Types reliés à un moteur existant ; les autres sont annoncés, jamais simulés. */
export const READY_TYPES: ConfigType[] = ["hotspot", "mobileMoney", "vpn", "multiwan"];
export const isReadyType = (v: unknown): v is ConfigType => READY_TYPES.includes(v as ConfigType);
export const isHotspot = (type: ConfigType) => type === "hotspot" || type === "mobileMoney";

/** Dernière installation réussie, sans aucun mot de passe. */
export type SavedSetup = {
  hotspotName: string;
  ssid: string;
  dnsName: string;
  portal: boolean;
  mikhmon: boolean;
  templateId: string | null;
  mikhmonModel?: string;
};

/** Relit la configuration enregistrée. Les comptes du portail (mots de passe) ne sortent pas du serveur. */
export function readSaved(config: unknown, wifiSsid: string | null): SavedSetup | null {
  if (!config || typeof config !== "object") return null;
  const c = config as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  // Une simple mémoire d'adresse de portail n'est pas une installation.
  if (!text(c.hotspotName)) return null;
  return {
    hotspotName: text(c.hotspotName),
    ssid: wifiSsid || text(c.ssid),
    dnsName: text(c.dnsName),
    portal: c.installCaptivePortal !== false,
    mikhmon: c.supportsContainers !== false,
    templateId: text(c.captiveTemplateId) || null,
    mikhmonModel: text(c.mikhmonModel) || undefined,
  };
}

/** Un forfait. `owned` : rattaché à ce routeur ; sinon partagé par tout le compte. */
export type Tariff = { name: string; price: number; amount: number; unit: DurationUnit; owned: boolean; active: boolean; added?: boolean };
/** Unités de la page Forfaits, telles qu'elles sont enregistrées. */
export const TARIFF_UNITS: { id: DurationUnit; stored: string; label: string }[] = [
  { id: "m", stored: "Minutes", label: "Minutes" },
  { id: "h", stored: "Hours", label: "Heures" },
  { id: "d", stored: "Days", label: "Jours" },
  { id: "w", stored: "Weeks", label: "Semaines" },
  { id: "mo", stored: "Months", label: "Mois" },
];

export type AssistantRouter = {
  id: string;
  name: string;
  model: string | null;
  status: string;
  site: string | null;
  /** Dernière copie complète, en millisecondes ; null = jamais. */
  backupAt: number | null;
  /** Nom technique du serveur hotspot (« hotspot1 »), pas le nom commercial. */
  serverName: string | null;
  saved: SavedSetup | null;
  bridge: { name: string; gatewayIp: string; subnetBits: number; ports: string[] } | null;
  templateId: string | null;
  tariffs: Tariff[];
  contact: { whatsapp: string; phone: string; vendors: unknown[] };
  /** Accès distants déjà ouverts. */
  services: string[];
};

export type HotspotForm = {
  hotspotName: string;
  ssid: string;
  dnsName: string;
  gatewayIp: string;
  subnetBits: number;
  ports: string[];
  portal: boolean;
  mikhmon: boolean;
  /** Accord d'effacer la clé USB non ext4, redemandé à chaque lecture du routeur. */
  formatUsb?: boolean;
  /** Forfaits ajoutés ici ; ceux du routeur viennent de la page Forfaits. */
  added: Tariff[];
  templateId: string | null;
  whatsapp: string;
  phone: string;
};
export type VpnForm = { services: RemoteAccessService[]; period: BillingPeriod };
export type Forms = { hotspot: HotspotForm; vpn: VpnForm; wan: DualWanForm };

/** Ce que les lectures (routeur, compte) ont appris. null = pas encore lu ou illisible. */
export type Facts = {
  gateways: boolean;
  backedUp: boolean;
  hasWifi: boolean | null;
  supportsContainers: boolean | null;
  containerUnlocked: boolean | null;
  requiresUsb: boolean;
  hasUsb: boolean;
  usbToErase?: { slot: string; fs: string } | null;
  engine: { ready: boolean; reason?: string } | null;
};

/** `fix` : ce qui se règle sans quitter l'étape. */
export type Check = { level: "block" | "risk" | "ok"; text: string; fix?: "mikhmon" | "usb" };

const isPrivate = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
/** ether1 reçoit internet ; l'ajouter au réseau des clients couperait tout. */
export const isWanPort = (name: string) => name === "ether1" || /wan/i.test(name);

export function checkConfig(type: ConfigType, forms: Forms, router: AssistantRouter, facts: Facts): Check[] {
  const out: Check[] = [];
  const block = (text: string, fix?: Check["fix"]) => out.push({ level: "block", text, fix });
  const risk = (text: string, fix?: Check["fix"]) => out.push({ level: "risk", text, fix });
  const ok = (text: string) => out.push({ level: "ok", text });

  if (router.status !== "online") block("Le routeur ne répond pas : rien ne peut lui être envoyé.");
  if (facts.backedUp) ok("Une copie du routeur est enregistrée.");
  else risk("Aucune copie récente : un retour en arrière serait manuel.");

  if (isHotspot(type)) {
    const f = forms.hotspot;
    if (!f.hotspotName.trim()) block("Donnez un nom au hotspot.");
    if (!f.dnsName.trim()) block("Donnez une adresse au portail, par exemple ma-zone.ci.");
    if (!f.ports.length) block("Choisissez au moins une prise ou un WiFi pour vos clients.");
    const wan = f.ports.filter(isWanPort);
    if (wan.length) block(`${wan.join(", ")} reçoit internet et ne peut pas servir aux clients.`);
    const net = computeSubnetInfo(f.gatewayIp.trim(), f.subnetBits);
    if (!net || !isPrivate(f.gatewayIp.trim())) block(`« ${f.gatewayIp} » n’est pas une adresse privée valide.`);
    else if (f.gatewayIp.trim() === net.networkAddress || f.gatewayIp.trim() === net.broadcastAddress) block("Cette adresse désigne le réseau entier : prenez celle qui finit par .1.");
    else ok(`Adresse ${f.gatewayIp}/${f.subnetBits} valide.`);
    if (router.bridge && (router.bridge.gatewayIp !== f.gatewayIp || router.bridge.subnetBits !== f.subnetBits))
      risk("L’adresse du réseau change : les clients connectés devront se reconnecter.");
    if (!tariffsOf(f, router).length) block("Ajoutez au moins un tarif : sans lui, aucun ticket ne peut être créé.");
    if (type === "mobileMoney") {
      if (!f.portal) block("Le paiement par Mobile Money passe par le portail captif : activez-le.");
      if (facts.gateways) ok("Un moyen de paiement est actif sur votre compte.");
      else risk("Aucun moyen de paiement actif : le portail s’affichera, mais personne ne pourra payer.");
    }
    if (f.mikhmon) {
      if (facts.supportsContainers === false) risk("Ce modèle n’exécute pas MikHmon : l’installation se fera sans lui.");
      else if (facts.requiresUsb && !facts.hasUsb) block("Ce modèle demande une clé USB pour MikHmon. Branchez-la, ou continuez sans lui.", "mikhmon");
      else if (facts.containerUnlocked === false) block("Les conteneurs sont verrouillés sur ce routeur : MikHmon attend leur déverrouillage, qui demande une brève coupure de courant.", "mikhmon");
      if (facts.usbToErase && facts.supportsContainers !== false) {
        if (f.formatUsb) risk("La clé USB sera effacée pour y installer MikHmon.", "usb");
        else block("La clé USB n’est pas en ext4 : MikHmon ne peut s’y installer qu’en l’effaçant.", "usb");
      }
    }
    if (facts.hasWifi === false && f.ssid.trim()) risk("Ce routeur n’a pas de WiFi intégré : le nom du réseau sera ignoré.");
    risk("Le routeur redémarre à la fin : le WiFi est coupé plusieurs minutes.");
  }

  if (type === "vpn") {
    const added = forms.vpn.services.filter((s) => !router.services.includes(s));
    if (!added.length) block("Choisissez au moins un accès à ouvrir.");
    else {
      ok("Le réseau de vos clients n’est pas touché.");
      risk("Chaque accès ouvre une adresse publique : gardez un mot de passe solide sur le routeur.");
    }
  }

  if (type === "multiwan") {
    const f = forms.wan;
    const a = f.wan1Interface.trim();
    const b = f.wan2Interface.trim();
    if (!a || !b) block("Indiquez les deux prises reliées à internet.");
    else if (a === b) block("Les deux connexions internet doivent être sur deux prises différentes.");
    if (f.mode === "complement" && !f.lanInterface.trim()) block("Indiquez le réseau du hotspot déjà en place.");
    if (facts.engine?.ready) ok("Le moteur de répartition répond.");
    else if (facts.engine) block(`Moteur de répartition indisponible : ${facts.engine.reason ?? "cause inconnue"}.`);
    risk("La sortie internet change pendant l’application : une courte coupure est possible.");
    if (f.detachWan2FromBridge) risk(`${b || "La seconde prise"} sort du réseau des clients : ce qui y est branché perd la connexion.`);
  }
  // Ce qui empêche d'abord, ce qui rassure en dernier.
  const rank = { block: 0, risk: 1, ok: 2 };
  return out.sort((x, y) => rank[x.level] - rank[y.level]);
}

const NOT_ASKED = "Non demandé";
export type Row = { label: string; now: string; next: string; changed: boolean };

/** Avant / après, réglage par réglage. « Inconnu » plutôt qu'une valeur devinée. */
export function compareConfig(type: ConfigType, forms: Forms, router: AssistantRouter): Row[] {
  const row = (label: string, now: string | null, next: string): Row => ({ label, now: now ?? "Non enregistré", next, changed: now !== next && !(now === null && next === NOT_ASKED) });
  if (isHotspot(type)) {
    const f = forms.hotspot;
    const b = router.bridge;
    const was = router.saved;
    const on = (v: boolean) => (v ? "Installé" : NOT_ASKED);
    const list = (ports: string[]) => [...ports].sort().join(", ");
    return [
      row("Nom du hotspot", was?.hotspotName ?? null, f.hotspotName.trim()),
      ...(f.ssid.trim() ? [row("Nom du WiFi", was?.ssid || null, f.ssid.trim())] : []),
      row("Adresse du réseau", b ? `${b.gatewayIp}/${b.subnetBits}` : null, `${f.gatewayIp.trim()}/${f.subnetBits}`),
      row("Prises des clients", b ? list(b.ports) : null, list(f.ports)),
      row("Adresse du portail", was?.dnsName || null, f.dnsName.trim()),
      row("Portail captif", was ? on(was.portal) : null, on(f.portal)),
      row("Tarifs", was ? String(router.tariffs.filter((t) => t.active).length) : null, String(tariffsOf(f, router).length)),
      row("Contact du portail", router.contact.whatsapp || router.contact.phone || null, f.whatsapp.trim() || f.phone.trim() || NOT_ASKED),
      row("MikHmon", was ? on(was.mikhmon) : null, on(f.mikhmon)),
    ];
  }
  if (type === "vpn")
    return forms.vpn.services.map((s) => {
      const open = router.services.includes(s);
      return row(serviceLabel(s), open ? "Ouvert" : "Fermé", "Ouvert");
    });
  const f = forms.wan;
  return [
    row("Arrivée internet 1", null, f.wan1Interface.trim()),
    row("Arrivée internet 2", null, f.wan2Interface.trim()),
    row("Antennes", null, starlinkPair(f.cas)?.label ?? f.cas),
    row("Répartition", null, starlinkPair(f.cas)?.ratio ?? ""),
    ...(f.detachWan2FromBridge ? [row(f.wan2Interface.trim(), null, "Sortie du réseau des clients")] : []),
  ];
}

export const tariffsOf = (form: HotspotForm, router: AssistantRouter) => [...router.tariffs.filter((t) => t.active), ...form.added];
export const tariffLabel = (t: Tariff) => buildCustomProfileLabel(t.amount, t.unit);

/** Ajoute un forfait, ou rend la raison du refus. */
export function addTariff(form: HotspotForm, router: AssistantRouter, amount: number, unit: DurationUnit, price: number): HotspotForm | string {
  if (!Number.isInteger(amount) || amount <= 0) return "Indiquez une durée entière, supérieure à 0.";
  if (!Number.isInteger(price) || price < 0) return "Indiquez un prix entier en XOF.";
  if ([...router.tariffs, ...form.added].some((t) => t.amount === amount && t.unit === unit)) return "Un tarif de cette durée existe déjà.";
  return { ...form, added: [...form.added, { name: buildCustomProfileName(amount, unit), price, amount, unit, owned: true, active: true, added: true }] };
}

/**
 * Ce que l'écran d'installation lit. Deux règles du moteur à respecter :
 * un contact absent serait EFFACÉ du portail ; et dès qu'une liste de forfaits
 * est envoyée, ceux du routeur qui n'y sont pas sont SUPPRIMÉS. On renvoie donc
 * toujours le contact, et la liste entière (inactifs compris) si on en ajoute.
 */
/** L'offre facturée pour ce type de hotspot. */
export const offerOf = (type: ConfigType): AutoSetupOffer => (type === "mobileMoney" ? "mobile_money" : "simple");

export function installSnapshot(form: HotspotForm, router: AssistantRouter, hasUsb: boolean, offer: AutoSetupOffer) {
  const units = Object.fromEntries(TARIFF_UNITS.map((u) => [u.id, u.stored]));
  const money = (t: Tariff) => (t.price > 0 ? `${tariffLabel(t)}, ${t.price.toLocaleString("fr-FR")} XOF` : tariffLabel(t));
  const profiles = new Map(tariffsOf(form, router).map((t) => {
    const name = /^\d{2}-[A-Z]/.test(t.name) ? t.name : buildCustomProfileName(t.amount, t.unit);
    return [name, buildVoucherProfile({ name, label: money(t), durationCode: buildCustomDurationCode(t.amount, t.unit), price: t.price })];
  }));
  return {
    offer, hotspotName: form.hotspotName.trim(), ssid: form.ssid.trim(), ssidTouched: true, dnsName: form.dnsName.trim(), dnsTouched: true,
    installCaptivePortal: form.portal, skipMikhmon: !form.mikhmon, hasUsbStorage: hasUsb, formatUsb: form.formatUsb === true, wanMode: "uni" as const,
    mikhmonModel: router.saved?.mikhmonModel, selectedTemplateId: form.templateId,
    portalSupportWhatsapp: form.whatsapp.trim(), portalSupportPhone: form.phone.trim(), portalVendors: router.contact.vendors,
    customProfiles: [...profiles.values()],
    customProfileMeta: form.added.length
      ? [...router.tariffs.filter((t) => t.owned), ...form.added].map((t) => ({ name: t.name, priceCents: t.price, durationValue: t.amount, durationUnit: units[t.unit] }))
      : [],
  };
}

/** Prix affiché avant l'accord ; un compte gratuit ou déjà payé paiera moins. */
export function vpnCost(form: VpnForm, router: AssistantRouter) {
  return form.services.filter((s) => !router.services.includes(s)).reduce((sum, s) => sum + remoteAccessPriceFcfa(s, form.period), 0);
}
export { periodLabel };

/** Causes que le routeur ou le réseau donnent en anglais. */
const CAUSES: [RegExp, string][] = [
  [/missing connection details/i, "ses identifiants de connexion manquent, ouvrez sa fiche pour les saisir"],
  [/invalid user|cannot log in|login failure/i, "nom ou mot de passe refusé"],
  [/timed? ?out|ETIMEDOUT/i, "délai dépassé"],
  [/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|socket|closed/i, "liaison coupée"],
];

/** Les messages techniques du routeur, dits simplement. */
export function plainError(message: string | null | undefined): string {
  if (!message) return "Cause inconnue. Réessayez dans un instant.";
  if (/^Not authenticated/i.test(message)) return "Votre session a expiré, ou votre rôle ne permet pas ce geste.";
  if (/^Router not found/i.test(message)) return "Routeur introuvable.";
  const prefix = /^(Could not connect|Le routeur ne répond pas|Connexion impossible|Failed to [a-z ]+|Detection failed)\s*[:.]?\s*/i;
  if (!prefix.test(message)) return message;
  const raw = message.replace(prefix, "");
  const cause = CAUSES.find(([pattern]) => pattern.test(raw))?.[1] ?? raw;
  const lead = /^(Could|Le routeur ne|Connexion)/i.test(message) ? "Le routeur ne répond pas" : "Le routeur a refusé la demande";
  return cause ? `${lead} : ${cause.replace(/\.$/, "")}.` : `${lead}.`;
}
