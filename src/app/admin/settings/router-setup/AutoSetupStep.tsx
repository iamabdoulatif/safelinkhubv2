"use client";

import MikhmonModelPicker from "./MikhmonModelPicker";
import { mikhmonModel, type MikhmonModel } from "@/lib/mikrotik/mikhmon-models";

/**
 * Étape 3 unique : configuration automatique complète. Remplace les
 * anciennes étapes 3 à 9 (Domaine/Wi-Fi, USB/MikHmon, Profils, Portail,
 * Récap, Test, Aperçu) par un seul écran où tout est pré-configuré :
 *
 * - SSID et domaine dérivés automatiquement du nom du hotspot (modifiables) ;
 * - MikHmon inclus automatiquement quand le matériel le permet, clé USB
 *   pré-détectée, avertissements uniquement quand ils s'appliquent ;
 * - profils voucher pré-remplis depuis les forfaits actifs de la page
 *   Forfaits (les nouveaux créés ici y sont synchronisés en retour) ;
 * - portail captif installé par défaut avec le modèle par défaut.
 *
 * Cet écran ne LANCE plus rien : « Lancer » passe à l'étape 4 (Installation),
 * qui exécute provisionHotspotStack et porte tout le retour (journal, erreurs,
 * déblocage de série, audit post-setup). Le paiement revient directement sur
 * cette étape 4 — plus de second clic après le checkout.
 */

import { useEffect, useRef, useState, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Cable, Check, Copy, Plus, Split, Trash2, X } from "lucide-react";
import FournisseurInternet from "./FournisseurInternet";
import { INTERNET_PROVIDERS, internetProvider, type InternetProviderId } from "@/lib/mikrotik/internet-providers";
import ChoiceCards from "@/components/ui/ChoiceCards";
import Disclosure from "@/components/ui/Disclosure";
import { Field, Input, Select } from "@/components/ui/Field";
import { getAutoSetupBillingStatus } from "@/lib/mikrotik/container-setup";
import {
  getAutoSetupGateConfigPublic,
  getAutoSetupGateStatus,
} from "@/lib/billing/auto-setup-authorization-actions";
import {
  AUTO_SETUP_OFFERS,
  autoSetupPriceFcfa,
  formatFcfa,
  isAutoSetupOffer,
  offerLabel,
  type AutoSetupOffer,
} from "@/lib/billing/auto-setup-gate-config";
import OfferCards from "./OfferCards";
import { STARLINK_PAIRS, starlinkPair, type DualWanForm } from "@/lib/mikrotik/dualwan-defaults";
import { dualWanEngineReady } from "@/lib/mikrotik/dualwan-actions";
import { listCaptiveTemplates, getRouterPortalBranding } from "@/lib/captive-templates/actions";
import { listActivePackages } from "@/lib/packages/actions";
import AutoSetupPaywallModal from "./AutoSetupPaywallModal";
import { checkDomainTaken } from "@/lib/net/domain-availability";
import { portalDomainSuggestions } from "@/lib/net/portal-domain";
import { networkNames } from "@/lib/net/network-name";
import { markConfirmed, saveSetupDraft } from "./setup-draft";
import type { AutoSetupSnapshot } from "@/lib/mikrotik/autosetup-request";
import {
  classForPrefix,
  CLASS_DEFAULT_PREFIX,
  CLASS_PREFIX_OPTIONS,
  computeSubnetInfo,
  GATEWAY_IP_PRESETS,
  getImpactNote,
  type NetworkClass,
} from "@/lib/net/subnet";
import {
  buildCustomDurationCode,
  buildCustomProfileLabel,
  buildCustomProfileName,
  buildVoucherProfile,
  lireForfaits,
  type DurationUnit,
  type VoucherProfile,
} from "@/lib/mikrotik/voucher-profiles";
import { detectRouterModel, type DetectedRouter } from "@/lib/mikrotik/device-detect";
import DetectedModelBadge from "./DetectedModelBadge";
import { useFormulaireNoura, type ChampNoura } from "@/components/support/noura-ecran";
import TrialBadge from "@/components/billing/TrialBadge";
import { DEVICE_MODE_UNLOCK_COMMAND } from "@/lib/mikrotik/provisioning-commands";
import { useTr } from "@/lib/i18n/phrases/client";
import { trDuration } from "@/lib/i18n/phrases/translate";

const DURATION_UNIT_OPTIONS: { value: DurationUnit; label: string }[] = [
  { value: "m", label: "Minutes" },
  { value: "h", label: "Heures" },
  { value: "d", label: "Jours" },
  { value: "w", label: "Semaines" },
  { value: "mo", label: "Mois" },
];

// Correspondance bidirectionnelle avec les unités des Forfaits
// (/admin/packages, voir CreatePackageModal.tsx).
const PACKAGE_DURATION_UNIT: Record<DurationUnit, string> = {
  m: "Minutes",
  h: "Hours",
  d: "Days",
  w: "Weeks",
  mo: "Months",
};
const DURATION_UNIT_FROM_PACKAGE: Record<string, DurationUnit> = {
  Minutes: "m",
  Hours: "h",
  Days: "d",
  Weeks: "w",
  Months: "mo",
};

function UnlockCommandBlock() {
  const tr = useTr();
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 rounded-lg bg-clay px-3 py-2.5">
      <p className="text-xs font-medium text-warn">
        {tr("Container verrouillé par le mode RouterOS — collez cette commande dans le terminal Winbox/SSH, puis confirmez en appuyant sur le bouton reset/mode (ou en débranchant/rebranchant l'appareil) dans les 10 minutes :")}
      </p>
      <div className="relative mt-1.5">
        <pre className="code-block px-3 py-2 pr-10">{DEVICE_MODE_UNLOCK_COMMAND}</pre>
        <button
          type="button"
          onClick={() => {
            try {
              navigator.clipboard?.writeText(DEVICE_MODE_UNLOCK_COMMAND);
            } catch {
              // non-fatal — la commande reste visible pour copie manuelle.
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          title={tr("Copier la commande")}
          className="absolute right-1.5 top-1.5 rounded-lg bg-slate-deep-line p-1.5 text-white hover:bg-slate-deep-line"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

/** Une partie du formulaire : titre à gauche, réglages à droite sur grand écran. */
function Section({ title, hint, wide, children }: { title: string; hint: string; wide?: boolean; children: ReactNode }) {
  const tr = useTr();
  return (
    <section className={`grid gap-x-8 gap-y-4 border-t border-line py-6 ${wide ? "" : "lg:grid-cols-[13rem_minmax(0,1fr)]"}`}>
      <div>
        <h3 className="text-base font-semibold text-ink">{tr(title)}</h3>
        <p className="mt-0.5 text-sm text-ink-soft">{tr(hint)}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}

function Option({ checked, onChange, title, text }: { checked: boolean; onChange: (oui: boolean) => void; title: string; text: string }) {
  const tr = useTr();
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5 text-sm hover:border-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>
        <span className="block font-medium text-ink">{tr(title)}</span>
        <span className="block text-ink-soft">{tr(text)}</span>
      </span>
    </label>
  );
}

export default function AutoSetupStep({
  onBack,
  onLaunch,
  routerId,
  routerName,
  savedProvider,
  savedSetup,
  hotspotBridge,
}: {
  onBack: () => void;
  // Passe à l'étape 4 (Installation) : c'est elle qui exécute
  // provisionHotspotStack — cette étape ne fait que valider, ouvrir le
  // paywall si besoin, puis y envoyer.
  onLaunch: () => void;
  routerId: string;
  routerName: string;
  /** Déjà connu pour ce routeur : la carte est choisie d'avance. */
  savedProvider: InternetProviderId | null;
  /** Saisie gardée par le serveur, reprise si cet onglet n'en a pas. */
  savedSetup: AutoSetupSnapshot | null;
  hotspotBridge: { gatewayIp: string; subnetBits: number } | null;
}) {
  const tr = useTr();
  const [detected, setDetected] = useState<DetectedRouter | null>(null);

  type BillingStatus = {
    isFree: boolean;
    alreadyBilled: boolean;
    feeCents: number;
    walletBalanceCents: number;
    sufficientBalance: boolean;
    unlimited?: boolean;
  };
  const [billing, setBilling] = useState<BillingStatus | null>(null);

  const archSupportsContainers = detected?.supportsContainers ?? true;
  const containerReady =
    detected === null
      ? true
      : detected.supportsContainers && detected.containerFeatureEnabled !== false;
  const containerBlockedReason: "architecture" | "device-mode" | null =
    detected === null || containerReady
      ? null
      : !detected.supportsContainers
        ? "architecture"
        : "device-mode";
  const requiresUsbForContainer = detected?.requiresUsbForContainer ?? false;
  const [revalidating, setRevalidating] = useState(false);

  function revalidateDetection() {
    setRevalidating(true);
    setFormatUsb(false); // la clé a pu changer : l'accord se redonne
    detectRouterModel(routerId).then((res) => {
      setRevalidating(false);
      if (res?.detected) setDetected(res.detected);
    });
  }

  // Le déverrouillage Container exige une confirmation physique côté
  // routeur — on re-vérifie automatiquement toutes les 15 s tant que le
  // blocage est visible, pour que l'écran se débloque tout seul.
  useEffect(() => {
    if (containerBlockedReason !== "device-mode") return;
    const interval = window.setInterval(() => {
      detectRouterModel(routerId).then((res) => {
        if (res?.detected) setDetected(res.detected);
      });
    }, 15000);
    return () => window.clearInterval(interval);
  }, [containerBlockedReason, routerId]);

  // ── Réseau du hotspot : pré-rempli depuis le bridge de l'Étape 2, mais
  // modifiable ici via les mêmes sélecteurs (IP de passerelle, classe
  // réseau, taille du sous-réseau /8→/24) que le configurateur de bridge —
  // une seule source de vérité, resynchronisée en DB au lancement.
  const savedPrefixBits = hotspotBridge?.subnetBits ?? 24;
  const initialClass = classForPrefix(savedPrefixBits);
  const hotspotAddress =
    hotspotBridge?.gatewayIp && hotspotBridge.gatewayIp !== "Not configured"
      ? hotspotBridge.gatewayIp
      : GATEWAY_IP_PRESETS[0];
  const networkClass: NetworkClass = initialClass;
  const hotspotPrefixBits = CLASS_PREFIX_OPTIONS[initialClass].includes(savedPrefixBits)
    ? savedPrefixBits
    : CLASS_DEFAULT_PREFIX[initialClass];

  // Le réseau (passerelle/classe/sous-réseau) est saisi UNE SEULE FOIS à
  // l'Étape 2 (topologie / assignation des interfaces au bridge) et hérité ici
  // en lecture seule — plus de double saisie. Les valeurs restent dans l'état
  // (pré-remplies depuis le bridge) pour le lancement et la persistance.

  // ── Essentiels : un seul champ obligatoire, le reste est dérivé ──────
  const [hotspotName, setHotspotName] = useState("");
  const [ssid, setSsid] = useState("");
  const [ssidTouched, setSsidTouched] = useState(false);
  const [dnsName, setDnsName] = useState("");
  const [dnsTouched, setDnsTouched] = useState(false);

  // Facultatif, et sans objet sur les modèles filaires (RB4011iGS+RM,
  // RB3011, RB5009, hEX…) : le champ SSID est alors masqué et aucun SSID
  // n'est dérivé du nom du hotspot ni envoyé au routeur.
  const hasWifi = detected?.hasWifi ?? true;

  const domainSuggestions = useMemo(() => portalDomainSuggestions(hotspotName), [hotspotName]);
  // Dépistage internet du domaine saisi. null = pas encore vérifié.
  const [domainCheck, setDomainCheck] = useState<{ domain: string; status: string } | null>(null);
  const [domainChecking, setDomainChecking] = useState(false);

  async function verifyDomain(value: string) {
    const domain = value.trim();
    if (!domain) {
      setDomainCheck(null);
      return;
    }
    setDomainChecking(true);
    setDomainCheck(await checkDomainTaken(domain));
    setDomainChecking(false);
  }

  function onHotspotNameChange(value: string) {
    setHotspotName(value);
    if (!ssidTouched && hasWifi) setSsid(networkNames(value)?.ssid ?? "");
    if (!dnsTouched) {
      setDnsName(portalDomainSuggestions(value)[0] ?? "");
      setDomainCheck(null);
    }
  }

  // Noms tirés du nom du routeur, remplis d'office et toujours modifiables.
  const names = useMemo(() => networkNames(routerName), [routerName]);
  const namesChanged = !!names && (hotspotName !== names.hotspot || (hasWifi && ssid !== names.ssid));

  function regenerateNames() {
    if (!names) return;
    const typed = ssidTouched || dnsTouched || (!!hotspotName.trim() && hotspotName !== names.hotspot);
    if (typed && !window.confirm(tr("Remplacer les noms que vous avez saisis par {0} et {1} ?", [names.hotspot, names.ssid]))) return;
    setHotspotName(names.hotspot);
    setSsid(names.ssid);
    setSsidTouched(false);
    setDnsName(portalDomainSuggestions(names.hotspot)[0] ?? "");
    setDnsTouched(false);
    setDomainCheck(null);
  }

  const [hasUsbStorage, setHasUsbStorage] = useState(false);
  const [usbTouched, setUsbTouched] = useState(false);
  // Accord d'effacer la clé : jamais relu de l'instantané, il se redonne à chaque passage.
  const [formatUsb, setFormatUsb] = useState(false);
  const [model, setModel] = useState<MikhmonModel>("sf");
  const [skipMikhmon, setSkipMikhmon] = useState(false);
  const [fournisseur, setFournisseur] = useState<InternetProviderId | null>(savedProvider);
  // Liaison(s) internet : « uni » (une seule) ou « dual » (deux liens —
  // ex. Starlink + FAI — répartis en PCC + failover). Choisi ici, appliqué
  // automatiquement à l'étape 4 juste après le hotspot, sans attendre.
  const [wanMode, setWanMode] = useState<"uni" | "dual">("uni");
  const [offerPicked, setOfferPicked] = useState<AutoSetupOffer | null>(null);
  // Quel couple d'antennes est branché : il fixe le ratio des seaux PCC.
  const [starlinkCas, setStarlinkCas] = useState<DualWanForm["cas"]>("cas1");
  // L'option n'est proposée que si le moteur qui la pose tourne — on ne
  // facture pas une configuration qui ne peut pas partir.
  const [moteur, setMoteur] = useState<{ ready: boolean; reason?: string } | null>(null);
  const [moteurEnCours, setMoteurEnCours] = useState(false);

  // Le partage de charge n'existe que pour deux antennes Starlink : les deux
  // choix se suivent, sinon l'écran annoncerait « Canalbox » et deux Starlink.
  function choisirFournisseur(id: InternetProviderId) {
    setFournisseur(id);
    if (id !== "starlink") setWanMode("uni");
  }
  function passerEnPartage() {
    setWanMode("dual");
    setFournisseur("starlink");
  }

  function choisirLiaison(mode: "uni" | "dual") {
    if (mode === "uni") {
      setWanMode("uni");
      return;
    }
    if (moteur?.ready) {
      passerEnPartage();
      return;
    }
    setMoteurEnCours(true);
    dualWanEngineReady().then((r) => {
      setMoteurEnCours(false);
      setMoteur(r);
      if (r.ready) passerEnPartage();
      else setWanMode("uni");
    });
  }
  const [installCaptivePortal, setInstallCaptivePortal] = useState(true);
  // Compte hotspot facultatif créé pour l'admin (accès internet via le portail
  // sans acheter de forfait). Vide = aucun compte créé.
  const [adminPortalUser, setAdminPortalUser] = useState("");
  const [adminPortalPassword, setAdminPortalPassword] = useState("");
  const [packageTemplates, setPackageTemplates] = useState<
    { id: string; name: string; isDefault: boolean }[]
  >([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  // ── Profils voucher : pré-remplis depuis les forfaits actifs ─────────
  const [customProfiles, setCustomProfiles] = useState<VoucherProfile[]>([]);
  // Seuls les profils créés ici (pas les importés) sont resynchronisés
  // comme forfaits, pour ne pas dupliquer ceux qui existent déjà.
  const [customProfileMeta, setCustomProfileMeta] = useState<
    {
      name: string;
      priceCents: number;
      durationValue: number;
      durationUnit: string;
      uploadMbps?: number;
      downloadMbps?: number;
    }[]
  >([]);
  const [customAmount, setCustomAmount] = useState("2");
  const [customUnit, setCustomUnit] = useState<DurationUnit>("d");
  const [customPrice, setCustomPrice] = useState("");
  // Variante facultative : « 01-MOIS » devient « 01-MOIS-TV-PC ».
  const [customVariant, setCustomVariant] = useState("");
  // Débit personnalisé (Mbps) du profil en cours de saisie — vide = pas de
  // limite (débit du lien).
  const [customUpload, setCustomUpload] = useState("");
  const [customDownload, setCustomDownload] = useState("");
  const [customProfileError, setCustomProfileError] = useState<string | null>(null);

  // ── Branding portail scopé au routeur (saisi ici) : contact support/
  //    paiement + « espaces vendeurs ». Prérempli depuis le routeur au montage.
  const [portalSupportWhatsapp, setPortalSupportWhatsapp] = useState("");
  const [portalSupportPhone, setPortalSupportPhone] = useState("");
  const [portalVendors, setPortalVendors] = useState<
    { name: string; location: string; phone: string }[]
  >([]);

  // ── Persistance de l'étape 3 à travers la redirection de paiement ────
  // Payer l'auto-setup fait une navigation pleine page vers GeniusPay puis
  // revient (?etape=3) : sans ça, tout ce que l'admin a saisi ici (nom hotspot,
  // SSID, DNS, réseau, profils-prix, template…) repartait à zéro. On sauvegarde
  // un instantané dans sessionStorage (par routeur, même onglet) et on le
  // restaure au montage. Effacé au succès du lancement.
  const persistKey = `slh:autosetup:${routerId}`;
  const hadSnapshotRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- hydratation ponctuelle au montage depuis sessionStorage (retour de paiement) ; l'init paresseux de useState provoquerait un mismatch d'hydratation SSR */
    try {
      // L'onglet d'abord (le plus récent), sinon la saisie gardée par le serveur.
      const raw = sessionStorage.getItem(persistKey);
      const s = (raw ? JSON.parse(raw) : savedSetup) as Record<string, unknown> | null;
      if (s) {
        hadSnapshotRef.current = true;
        if (typeof s.hotspotName === "string") setHotspotName(s.hotspotName);
        if (typeof s.ssid === "string") setSsid(s.ssid);
        if (typeof s.ssidTouched === "boolean") setSsidTouched(s.ssidTouched);
        if (typeof s.dnsName === "string") setDnsName(s.dnsName);
        if (typeof s.dnsTouched === "boolean") setDnsTouched(s.dnsTouched);
        /* Passerelle/classe/sous-réseau : PAS restaurés depuis l'instantané —
           l'Étape 2 est la seule source de vérité. Un instantané pris avant
           un changement de bridge relançait l'auto-setup sur l'ancien réseau. */
        if (typeof s.hasUsbStorage === "boolean") setHasUsbStorage(s.hasUsbStorage);
        if (typeof s.usbTouched === "boolean") setUsbTouched(s.usbTouched);
        setModel(mikhmonModel(s.mikhmonModel).id);
        if (typeof s.skipMikhmon === "boolean") setSkipMikhmon(s.skipMikhmon);
        const connu = internetProvider(s.internetProvider);
        if (connu) setFournisseur(connu.id);
        if (isAutoSetupOffer(s.offer)) setOfferPicked(s.offer);
        if (s.wanMode === "uni" || s.wanMode === "dual") setWanMode(s.wanMode);
        const paire = STARLINK_PAIRS.find((p) => p.cas === s.starlinkCas);
        if (paire) setStarlinkCas(paire.cas);
        if (typeof s.installCaptivePortal === "boolean")
          setInstallCaptivePortal(s.installCaptivePortal);
        if (typeof s.adminPortalUser === "string") setAdminPortalUser(s.adminPortalUser);
        if (typeof s.adminPortalPassword === "string")
          setAdminPortalPassword(s.adminPortalPassword);
        if (typeof s.selectedTemplateId === "string") setSelectedTemplateId(s.selectedTemplateId);
        if (Array.isArray(s.customProfiles)) setCustomProfiles(s.customProfiles as VoucherProfile[]);
        if (Array.isArray(s.customProfileMeta))
          setCustomProfileMeta(s.customProfileMeta as typeof customProfileMeta);
        if (typeof s.customAmount === "string") setCustomAmount(s.customAmount);
        if (s.customUnit) setCustomUnit(s.customUnit as DurationUnit);
        if (typeof s.customPrice === "string") setCustomPrice(s.customPrice);
        if (typeof s.customUpload === "string") setCustomUpload(s.customUpload);
        if (typeof s.customDownload === "string") setCustomDownload(s.customDownload);
        if (typeof s.portalSupportWhatsapp === "string")
          setPortalSupportWhatsapp(s.portalSupportWhatsapp);
        if (typeof s.portalSupportPhone === "string")
          setPortalSupportPhone(s.portalSupportPhone);
        if (Array.isArray(s.portalVendors))
          setPortalVendors(s.portalVendors as typeof portalVendors);
      }
    } catch {
      /* sessionStorage indisponible / JSON corrompu : on repart des défauts */
    }
    if (!hadSnapshotRef.current && names) {
      setHotspotName(names.hotspot);
      setSsid(names.ssid);
      setDnsName(portalDomainSuggestions(names.hotspot)[0] ?? "");
    }
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Une seule fois par routeur : la saisie en cours ne doit pas être remplacée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistKey]);

  useEffect(() => {
    if (!hydrated) return; // n'écrase pas l'instantané avec les défauts avant restauration
    try {
      sessionStorage.setItem(
        persistKey,
        JSON.stringify({
          hotspotName,
          ssid,
          ssidTouched,
          dnsName,
          dnsTouched,
          hotspotAddress,
          networkClass,
          hotspotPrefixBits,
          hasUsbStorage,
          formatUsb,
          usbToErase: detected?.usbToErase ?? null,
          usbTouched,
          mikhmonModel: model,
          skipMikhmon,
          internetProvider: fournisseur,
          offer: offerPicked ?? undefined,
          wanMode,
          starlinkCas,
          installCaptivePortal,
          adminPortalUser,
          adminPortalPassword,
          selectedTemplateId,
          // Libellé seul, pour l'écran d'installation qui l'affiche pendant
          // l'attente : il ne relit pas la liste des modèles.
          selectedTemplateName:
            packageTemplates.find((t) => t.id === selectedTemplateId)?.name ?? null,
          customProfiles,
          customProfileMeta,
          customAmount,
          customUnit,
          customPrice,
          customUpload,
          customDownload,
          portalSupportWhatsapp,
          portalSupportPhone,
          portalVendors,
        }),
      );
    } catch {
      /* quota / mode privé : la persistance est best-effort */
    }
    // Et sur le serveur, une fois la frappe posée.
    const timer = window.setTimeout(() => {
      saveSetupDraft(routerId).then((ok) => setDraftSaved(ok)).catch(() => setDraftSaved(false));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    persistKey,
    routerId,
    detected?.usbToErase,
    hotspotName,
    ssid,
    ssidTouched,
    dnsName,
    dnsTouched,
    hotspotAddress,
    networkClass,
    hotspotPrefixBits,
    hasUsbStorage,
    formatUsb,
    usbTouched,
    model,
    skipMikhmon,
    fournisseur,
    offerPicked,
    wanMode,
    starlinkCas,
    installCaptivePortal,
    adminPortalUser,
    adminPortalPassword,
    selectedTemplateId,
    packageTemplates,
    customProfiles,
    customProfileMeta,
    customAmount,
    customUnit,
    customPrice,
    customUpload,
    customDownload,
    portalSupportWhatsapp,
    portalSupportPhone,
    portalVendors,
  ]);

  useEffect(() => {
    listCaptiveTemplates().then((rows) => {
      const templates = rows
        .filter((r) => r.templateType === "package")
        .map((r) => ({ id: r.id, name: r.name, isDefault: r.isDefault }));
      setPackageTemplates(templates);
      const preselected = templates.find((t) => t.isDefault) ?? templates[0];
      // Ne pas écraser le template restauré depuis l'instantané de paiement.
      if (preselected && !hadSnapshotRef.current) setSelectedTemplateId(preselected.id);
    });
    listActivePackages(routerId).then((pkgs) => {
      // État restauré (retour de paiement) : les profils de l'instantané font
      // foi — on ne ré-importe pas (ça re-ajouterait ceux que l'admin a retirés).
      if (hadSnapshotRef.current) return;
      const imported: VoucherProfile[] = [];
      for (const pkg of pkgs) {
        const unit = DURATION_UNIT_FROM_PACKAGE[pkg.durationUnit];
        if (!unit) continue;
        const name = buildCustomProfileName(pkg.durationValue, unit);
        if (imported.some((p) => p.name === name)) continue;
        imported.push(
          buildVoucherProfile({
            name,
            label:
              pkg.priceCents > 0
                ? `${buildCustomProfileLabel(pkg.durationValue, unit)} — ${pkg.priceCents.toLocaleString("fr-FR")} XOF`
                : buildCustomProfileLabel(pkg.durationValue, unit),
            durationCode: buildCustomDurationCode(pkg.durationValue, unit),
            price: pkg.priceCents,
          }),
        );
      }
      if (imported.length > 0) {
        setCustomProfiles((prev) => {
          const existing = new Set(prev.map((p) => p.name));
          return [...prev, ...imported.filter((p) => !existing.has(p.name))];
        });
      }
    });
    // routerId est stable pour la durée de vie du composant : la dépendance
    // satisfait le linter sans re-déclencher le préremplissage.
  }, [routerId]);

  // Préremplit le branding portail (contact + vendeurs) depuis le routeur, pour
  // que re-lancer l'auto-setup ne réécrase pas ce qui a déjà été saisi. Ignoré
  // si l'état a été restauré depuis l'instantané de paiement (fait déjà foi).
  // brandingLoadedRef garde contre un lancement AVANT résolution : tant qu'on
  // n'a pas chargé l'existant, on n'envoie pas le branding (undefined = ne pas
  // toucher) pour ne jamais effacer par erreur.
  const brandingLoadedRef = useRef(false);
  useEffect(() => {
    getRouterPortalBranding(routerId).then((b) => {
      brandingLoadedRef.current = true;
      if (hadSnapshotRef.current) return;
      setPortalSupportWhatsapp(b.supportWhatsapp);
      setPortalSupportPhone(b.supportPhone);
      setPortalVendors(b.vendors);
    });
  }, [routerId]);

  // La détection USB arrive après le montage — on l'adopte tant que
  // l'admin n'a pas touché la case lui-même.
  const detectedHasUsb = detected?.hasUsbStorage ?? false;
  const [prevDetectedHasUsb, setPrevDetectedHasUsb] = useState(detectedHasUsb);
  if (detectedHasUsb !== prevDetectedHasUsb) {
    setPrevDetectedHasUsb(detectedHasUsb);
    if (!usbTouched) setHasUsbStorage(detectedHasUsb);
  }

  useEffect(() => {
    if (detected === null) return;
    let cancelled = false;
    getAutoSetupBillingStatus(routerId).then((res) => {
      if (cancelled) return;
      if (res?.success) {
        setBilling({
          isFree: res.isFree,
          alreadyBilled: res.alreadyBilled,
          feeCents: res.feeCents,
          walletBalanceCents: res.walletBalanceCents,
          sufficientBalance: res.sufficientBalance,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [detected, routerId]);

  // TEMPORAIRE — porte de monétisation manuelle : hors superadmin, le
  // lancement est bloqué tant qu'une demande n'est pas validée.
  // TODO: Remplacer par système de paiement intégré.
  const [gate, setGate] = useState<{
    superadmin: boolean;
    authorized: boolean;
    paidOffer: AutoSetupOffer | null;
    latestStatus: string | null;
  } | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [tarifs, setTarifs] = useState<Awaited<ReturnType<typeof getAutoSetupGateConfigPublic>> | null>(null);
  const dualWanFcfa = tarifs?.prices.dualWanFcfa ?? null;
  useEffect(() => {
    let cancelled = false;
    getAutoSetupGateConfigPublic().then((c) => {
      if (!cancelled) setTarifs(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshGate = () => {
    getAutoSetupGateStatus(routerId).then(setGate);
  };
  useEffect(() => {
    let cancelled = false;
    getAutoSetupGateStatus(routerId).then((g) => {
      if (!cancelled) setGate(g);
    });
    return () => {
      cancelled = true;
    };
  }, [routerId]);

  // Retirer puis ajouter dans le même élan se fait avant le rendu suivant : la liste affichée serait en retard.
  const nomsPris = useRef(new Set<string>());
  useEffect(() => {
    nomsPris.current = new Set(customProfiles.map((p) => p.name));
  }, [customProfiles]);

  /** Ajoute un profil, ou rend la raison du refus. */
  function ajouterProfil(amount: number, unit: DurationUnit, price: number, variant = "", up?: number, down?: number): string | null {
    if (!Number.isInteger(amount) || amount <= 0) return tr("Indiquez une durée entière supérieure à 0.");
    if (!Number.isInteger(price) || price < 0) return tr("Indiquez un prix entier (XOF) supérieur ou égal à 0.");
    const name = buildCustomProfileName(amount, unit, variant);
    if (nomsPris.current.has(name)) return tr("Un profil \"{0}\" existe déjà.", [name]);
    // Débit optionnel (Mbps) : les deux doivent être renseignés et > 0 pour
    // poser une limite ; sinon aucune limite (débit du lien).
    if (
      (up !== undefined && (!Number.isFinite(up) || up <= 0)) ||
      (down !== undefined && (!Number.isFinite(down) || down <= 0))
    ) {
      return tr("Débit invalide : indiquez des valeurs (Mbps) supérieures à 0, ou laissez vide.");
    }
    const hasBandwidth = up !== undefined && down !== undefined;
    nomsPris.current.add(name);
    const baseLabel = buildCustomProfileLabel(amount, unit, variant);
    setCustomProfiles((prev) => [
      ...prev,
      buildVoucherProfile({
        name,
        label: price > 0 ? `${baseLabel} — ${price.toLocaleString("fr-FR")} XOF` : baseLabel,
        durationCode: buildCustomDurationCode(amount, unit),
        price,
        uploadMbps: up,
        downloadMbps: down,
      }),
    ]);
    setCustomProfileMeta((prev) => [
      ...prev,
      {
        name,
        priceCents: price,
        durationValue: amount,
        durationUnit: PACKAGE_DURATION_UNIT[unit],
        ...(hasBandwidth ? { uploadMbps: up, downloadMbps: down } : {}),
      },
    ]);
    return null;
  }

  function addCustomProfile() {
    const nombre = (saisie: string) => (saisie.trim() === "" ? undefined : Number(saisie));
    const refus = ajouterProfil(Number(customAmount), customUnit, nombre(customPrice) ?? 0, customVariant, nombre(customUpload), nombre(customDownload));
    setCustomProfileError(refus);
    if (refus) return;
    setCustomPrice("");
    setCustomVariant("");
    setCustomUpload("");
    setCustomDownload("");
  }

  function removeCustomProfile(name: string) {
    nomsPris.current.delete(name);
    setCustomProfiles((prev) => prev.filter((p) => p.name !== name));
    setCustomProfileMeta((prev) => prev.filter((p) => p.name !== name));
  }

  const subnet = computeSubnetInfo(hotspotAddress.trim(), hotspotPrefixBits);

  const mikhmonIncluded = archSupportsContainers && !skipMikhmon;
  const usbToErase = mikhmonIncluded ? (detected?.usbToErase ?? null) : null;

  function launch() {
    // Porte de monétisation : si non autorisé (et pas superadmin), on ouvre
    // le modal de paiement au lieu de lancer. L'étape 4 (Installation) et le
    // serveur revérifient de toute façon — l'UI n'est qu'un raccourci.
    if (gate && !gate.superadmin && !gate.authorized) {
      setPaywallOpen(true);
      return tr("L'installation est à régler d'abord. Le paiement se fait à l'écran, je ne m'en occupe pas à la voix.");
    }
    markConfirmed(routerId);
    onLaunch();
  }

  // Non superadmin → soumis à la porte de monétisation manuelle.
  const underManualGate = gate ? !gate.superadmin : false;

  // Une offre réglée ne se change plus : c'est elle qui s'installe.
  const paidOffer = gate?.paidOffer ?? null;
  const offer = paidOffer ?? offerPicked;
  const totalFcfa = tarifs && offer && underManualGate && !paidOffer ? autoSetupPriceFcfa(tarifs.prices, offer, wanMode === "dual") : null;
  function choisirOffre(id: AutoSetupOffer) {
    setOfferPicked(id);
    // Sans portail, il n'y a pas d'endroit où payer.
    if (id === "mobile_money") setInstallCaptivePortal(true);
  }

  /** Ce qui empêche le lancement : bouton grisé, et raison dite par Noura. */
  const launchBlocked = !hotspotBridge
    ? tr("Le réseau n'est pas configuré. Revenez à l'étape 2.")
    : underManualGate && !offer
      ? tr("Choisissez votre offre.")
    : !paidOffer && offer === "mobile_money" && !installCaptivePortal
      ? tr("Le paiement par Mobile Money passe par le portail captif : activez-le, ou prenez l'offre Hotspot simple.")
    : !fournisseur
      ? tr("Choisissez le fournisseur internet de ce routeur.")
    : !hotspotName.trim()
      ? tr("Il manque le nom du hotspot.")
      : !subnet
        ? tr("L'adresse du réseau n'est pas valide.")
        : mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage
          ? tr("Ce modèle demande une clé USB pour MikHmon. Branchez-la, ou retirez MikHmon.")
        : usbToErase && !formatUsb
          ? tr("La clé USB n'est pas en ext4 : il faut l'effacer pour y installer MikHmon. Cochez l'accord à l'écran, retirez la clé, ou retirez MikHmon.")
          : mikhmonIncluded && containerBlockedReason === "device-mode"
            ? tr("Les conteneurs sont verrouillés sur le routeur. Suivez la consigne à l'écran, ou retirez MikHmon.")
            : // Sous la porte manuelle (non superadmin), le bouton reste cliquable même
              // sans solde wallet : le clic ouvre le paywall de paiement/demande. La
              // facturation wallet ne bloque que hors porte (superadmin/essai gratuit).
              !underManualGate && billing !== null && !billing.sufficientBalance
              ? tr("Le solde du portefeuille ne suffit pas. La recharge se fait à l'écran.")
              : undefined;

  const ouiNon = (id: string, libelle: string, actuel: boolean, changer: (oui: boolean) => void, aide?: string): ChampNoura => ({
    id,
    libelle,
    aide,
    valeur: actuel ? "oui" : "non",
    options: ["oui", "non"],
    ecrire: (valeur) => changer(valeur === "oui"),
  });
  useFormulaireNoura({
    etape: "Étape 3 sur 4 : configuration du hotspot",
    bienvenue: underManualGate && !offer && tarifs
      ? `Quelle offre voulez-vous ? ${AUTO_SETUP_OFFERS.map((o) => `${o.label} à ${formatFcfa(autoSetupPriceFcfa(tarifs.prices, o.id))}`).join(", ou ")}. Dites-le-moi, je choisis la carte.`
      : !fournisseur
      ? "Par quel fournisseur internet arrive-t-il sur ce routeur : Canalbox, Moov, MTN, Orange, Starlink ou Amazon Leo ? Dites-le-moi, je choisis la carte."
      : hotspotName.trim()
      ? "La configuration est presque prête. Dites-moi ce qui reste à changer : le nom, les forfaits, le contact ou les vendeurs. Sinon, demandez-moi de lancer."
      : "Voici la configuration du hotspot. Quel nom voulez-vous lui donner ? Je proposerai le nom du Wi-Fi et le domaine.",
    etat: [
      `Réseau : ${hotspotAddress}/${hotspotPrefixBits}`,
      !hotspotBridge && "bridge manquant, à faire à l'étape 2",
      containerBlockedReason === "device-mode" && !skipMikhmon && "conteneurs verrouillés sur le routeur : confirmer par une coupure de courant, ou choisir « MikHmon : non »",
      mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage && "ce modèle demande une clé USB pour MikHmon",
      usbToErase && !formatUsb && "la clé USB n'est pas en ext4 : l'accord pour l'effacer se coche à l'écran, jamais à la voix",
      gate && !gate.superadmin && !gate.authorized && "le lancement ouvre d'abord le paiement, qui se fait à l'écran",
    ].filter(Boolean).join(" ; "),
    action: {
      libelle: "Lancer l'auto-setup complet",
      verbe: "lance",
      effet: "Le routeur est reconfiguré puis redémarre : le Wi-Fi est coupé plusieurs minutes.",
      bloque: launchBlocked,
      faire: launch,
    },
    champs: [
      ...(paidOffer
        ? []
        : [
            {
              id: "offre",
              libelle: "Offre",
              valeur: offer ? offerLabel(offer, true) : "",
              options: AUTO_SETUP_OFFERS.map((o) => o.label),
              aide: `obligatoire, à demander en premier ; elle fixe le prix : ${AUTO_SETUP_OFFERS.map((o) => `${o.label}${tarifs ? ` ${formatFcfa(autoSetupPriceFcfa(tarifs.prices, o.id))}` : ""} (${o.text})`).join(" ; ")}. Dis le prix avant de choisir`,
              ecrire(valeur: string) {
                const choix = AUTO_SETUP_OFFERS.find((o) => o.label === valeur);
                if (!choix) return "Cette offre n'existe pas.";
                choisirOffre(choix.id);
              },
            },
          ]),
      {
        id: "fournisseur_internet",
        libelle: "Fournisseur internet",
        valeur: internetProvider(fournisseur)?.name ?? "",
        options: INTERNET_PROVIDERS.map((p) => p.name),
        aide: "obligatoire ; l'abonnement branché sur ce routeur ; « Autre connexion » pour la 4G, la radio ou un autre opérateur",
        ecrire(valeur) {
          const choix = INTERNET_PROVIDERS.find((p) => p.name === valeur);
          if (!choix) return "Ce fournisseur n'est pas dans la liste.";
          choisirFournisseur(choix.id);
        },
      },
      {
        id: "nom_hotspot",
        libelle: "Nom du hotspot",
        valeur: hotspotName,
        aide: "obligatoire ; en majuscules avec des tirets, ex. MIRADOR-WIFI",
        ecrire: onHotspotNameChange,
      },
      ...(hasWifi
        ? [
            {
              id: "nom_wifi",
              libelle: "Nom du réseau Wi-Fi (SSID)",
              valeur: ssid,
              aide: "se remplit seul d'après le nom du hotspot ; à changer seulement s'il en veut un autre",
              ecrire(valeur: string) {
                setSsidTouched(true);
                setSsid(valeur);
              },
            },
          ]
        : []),
      {
        id: "domaine",
        libelle: "Domaine du portail",
        valeur: dnsName,
        aide: `se remplit seul ; nom court affiché aux clients. Suggestions : ${domainSuggestions.join(", ") || "après le nom"}`,
        ecrire(valeur) {
          setDnsTouched(true);
          setDnsName(valeur);
          void verifyDomain(valeur);
        },
      },
      ...(customProfiles.length
        ? [
            {
              id: "retirer_forfait",
              libelle: "Forfait à retirer",
              valeur: "",
              aide: "un seul à la fois",
              options: customProfiles.map((p) => p.label),
              ecrire(valeur: string) {
                const profil = customProfiles.find((p) => p.label === valeur);
                if (profil) removeCustomProfile(profil.name);
              },
            },
          ]
        : []),
      {
        id: "forfaits",
        libelle: "Forfaits",
        valeur: customProfiles.length ? `déjà là : ${customProfiles.map((p) => p.label).join(", ")}` : "",
        aide: "ajoute un forfait, ou change son prix s'il est déjà là ; écris « durée=prix en francs », séparés par « ; », durée en m (minutes), h, d (jours), w (semaines), mo (mois) ; ex. 1h=100;1d=500;1mo=5000",
        ecrire(valeur) {
          const forfaits = lireForfaits(valeur);
          if (!forfaits) return `Forfait illisible : « ${valeur} ».`;
          return forfaits.flatMap((f) => {
            const name = buildCustomProfileName(f.duree, f.unite, "");
            const deja = customProfileMeta.find((p) => p.name === name);
            removeCustomProfile(name);
            return ajouterProfil(f.duree, f.unite, f.prix, "", deja?.uploadMbps, deja?.downloadMbps) ?? [];
          }).join(" ") || undefined;
        },
      },
      ouiNon("portail_captif", "Installer le portail captif", installCaptivePortal, setInstallCaptivePortal, "oui conseillé : forfaits et paiement mobile money"),
      ...(installCaptivePortal && packageTemplates.length > 1
        ? [
            {
              id: "modele_portail",
              libelle: "Modèle de portail",
              valeur: packageTemplates.find((t) => t.id === selectedTemplateId)?.name ?? "",
              options: packageTemplates.map((t) => t.name),
              ecrire: (valeur: string) => setSelectedTemplateId(packageTemplates.find((t) => t.name === valeur)?.id ?? null),
            },
          ]
        : []),
      ...(installCaptivePortal
        ? [
            { id: "whatsapp", libelle: "WhatsApp d'assistance", valeur: portalSupportWhatsapp, aide: "facultatif, affiché aux clients ; ex. +225 07 00 00 00 00", ecrire: setPortalSupportWhatsapp },
            { id: "telephone", libelle: "Téléphone d'assistance", valeur: portalSupportPhone, aide: "facultatif, affiché aux clients", ecrire: setPortalSupportPhone },
            {
              id: "vendeur",
              libelle: "Vendeur à ajouter",
              valeur: portalVendors.length ? `déjà là : ${portalVendors.map((v) => v.name).join(", ")}` : "",
              aide: "facultatif, un à la fois : « nom ; quartier ; téléphone »",
              ecrire(valeur: string) {
                const [name = "", location = "", phone = ""] = valeur.split(";").map((m) => m.trim());
                if (!name) return "Il faut au moins le nom du vendeur.";
                setPortalVendors((prev) => [...prev.filter((v) => v.name.trim().toLowerCase() !== name.toLowerCase()), { name, location, phone }]);
              },
            },
          ]
        : []),
      {
        id: "antennes",
        libelle: "Connexion internet",
        valeur: wanMode === "dual" ? "partage de charge" : "un seul WAN",
        options: ["un seul WAN", "partage de charge"],
        aide: `« partage de charge » (deux antennes Starlink, aussi appelé multi-WAN ou dual WAN) est une option PAYANTE${dualWanFcfa !== null ? `, ${formatFcfa(dualWanFcfa)}` : ""} : même s'il dit avoir deux antennes, dis-lui d'abord le prix et attends son accord avant de la choisir`,
        ecrire: (valeur) => choisirLiaison(valeur === "partage de charge" ? "dual" : "uni"),
      },
      ...(archSupportsContainers
        ? [
            ouiNon("mikhmon", "Installer MikHmon", !skipMikhmon, (oui) => setSkipMikhmon(!oui)),
            ...(!skipMikhmon && !detected?.model?.noUsbPort
              ? [
                  ouiNon("cle_usb", "Clé USB branchée sur le routeur", hasUsbStorage, (oui) => {
                    setUsbTouched(true);
                    setHasUsbStorage(oui);
                  }),
                ]
              : []),
          ]
        : []),
      { id: "identifiant_admin", libelle: "Identifiant du compte administrateur du portail", valeur: adminPortalUser, aide: "facultatif ; son mot de passe se tape à l'écran", ecrire: setAdminPortalUser },
    ],
  });

  return (
    // L'animation d'entrée (slide/fondu) est portée par le wrapper d'étape
    // du RouterSetupWizard pour suivre la direction de navigation.
    <div className="mt-6 sm:mt-8 border border-line bg-paper p-4 sm:p-6 rounded-xl">
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-ink">{tr("Étape 3 : configuration automatique")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {billing?.unlimited ? (
            <TrialBadge active activeLabel={tr("Compte illimité — Superadmin")} />
          ) : (
            // Les badges de facturation wallet n'ont plus de sens sous la porte
            // manuelle (le paiement passe par la demande d'autorisation).
            !underManualGate &&
            billing &&
            (billing.isFree || billing.alreadyBilled) && (
              <TrialBadge
                active
                activeLabel={billing.alreadyBilled ? tr("Déjà configuré") : tr("1er routeur gratuit")}
              />
            )
          )}
          {underManualGate &&
            (gate?.authorized ? (
              <span className="rounded-full bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok">
                {tr("Accès autorisé")}
              </span>
            ) : (
              <span className="rounded-full bg-warn-soft px-2.5 py-1 text-xs font-medium text-warn">
                {gate?.latestStatus === "pending" ? tr("Demande en attente") : tr("Payant")}
              </span>
            ))}
        </div>
      </div>
      <p className="mt-1 max-w-prose text-sm text-ink-soft">
        {tr("Tout est déjà rempli. Choisissez votre offre et votre connexion, nommez le hotspot, puis lancez.")}
      </p>

      <div className="my-4">
        <DetectedModelBadge routerId={routerId} onDetected={setDetected} />
      </div>

      {!hotspotBridge && (
        <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
          {tr("Configurez d'abord le bridge du hotspot à l'étape 2 : ses ports et son réseau sont repris ici.")}
        </p>
      )}

      {/* ── L'offre : elle fixe le prix ──────────────────────────────── */}
      <Section
        title={tr("Votre offre")}
        hint={paidOffer ? tr("Déjà réglée pour ce routeur.") : tr("Un seul paiement par routeur, montré avant de lancer.")}
        wide
      >
        <OfferCards value={offer} onChange={choisirOffre} prices={tarifs?.prices ?? null} paid={paidOffer} />
        {offer === "mobile_money" && tarifs?.portalPayments === false && (
          <p role="status" className="rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
            {tr("Aucun moyen de paiement n'est actif sur votre compte : le portail s'affichera, mais personne ne pourra payer.")}{" "}
            <Link href="/admin/settings/payment-gateways" className="font-semibold underline">
              {tr("Activer un moyen de paiement")}
            </Link>
          </p>
        )}
      </Section>

      {/* ── Le fournisseur ───────────────────────────────────────────── */}
      <Section title={tr("Fournisseur internet")} hint={tr("L'abonnement qui alimente ce routeur.")}>
        <FournisseurInternet value={fournisseur} onChange={choisirFournisseur} routerName={routerName} />
      </Section>

      {/* ── Connexion internet ───────────────────────────────────────── */}
      <Section
        title={tr("Connexion internet")}
        hint={tr("Combien de connexions arrivent sur ce routeur ?")}
      >
        <ChoiceCards
          name="wan-mode"
          aria-label={tr("Connexion internet")}
          className="md:grid-cols-2"
          value={wanMode}
          onChange={choisirLiaison}
          options={[
            {
              value: "uni",
              icon: Cable,
              title: tr("Un seul WAN"),
              text: tr("Une seule connexion internet, celle détectée à l'étape 2. C'est le cas le plus courant."),
              meta: tr("Sans supplément"),
            },
            {
              value: "dual",
              icon: Split,
              title: tr("Partage de charge"),
              text: tr("Deux antennes Starlink se partagent les clients. Si l'une tombe, l'autre prend le relais."),
              meta: moteurEnCours
                ? tr("Vérification…")
                : dualWanFcfa !== null
                  ? `+ ${formatFcfa(dualWanFcfa)}`
                  : tr("Option payante"),
              disabled: moteurEnCours,
            },
          ]}
        />

        {moteur && !moteur.ready && (
          <p role="status" className="rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
            {tr("Le partage de charge est indisponible pour le moment : ")}{moteur.reason}{tr(". Il n'est pas facturé. L'installation continue avec un seul WAN, et vous pourrez l'ajouter plus tard depuis la fiche du routeur.")}
          </p>
        )}

        {wanMode === "dual" && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              id="starlink-pair"
              label={tr("Antennes branchées (port 1 + port 2)")}
              hint={tr("{0} Répartition {1}.", [tr(starlinkPair(starlinkCas)?.aide), starlinkPair(starlinkCas)?.ratio])}
            >
              <Select
                value={starlinkCas}
                onChange={(e) => setStarlinkCas(e.target.value as DualWanForm["cas"])}
              >
                {STARLINK_PAIRS.map((p) => (
                  <option key={p.cas} value={p.cas}>
                    {tr(p.label)}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="self-center text-sm text-ink-soft">
              {tr("Les deux antennes doivent déjà être branchées, la seconde sur le port 2. Le partage démarre juste après le hotspot.")}
              {!gate?.superadmin && tr(" Un seul paiement couvre toute l'installation.")}
            </p>
          </div>
        )}
      </Section>

      {/* ── Identité et réseau du hotspot ────────────────────────────── */}
      <Section
        title="Hotspot"
        hint={
          hasWifi
            ? tr("Le nom du Wi-Fi et le domaine se remplissent d'après le nom du hotspot.")
            : tr("Ce modèle n'a pas de Wi-Fi. Le domaine se remplit d'après le nom du hotspot.")
        }
      >
        <div className={`grid gap-4 ${hasWifi ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          <Field id="as-hotspot-name" label={tr("Nom du hotspot")} required>
            <Input
              value={hotspotName}
              onChange={(e) => onHotspotNameChange(e.target.value)}
              placeholder="MIRADOR-WIFI"
            />
          </Field>
          {hasWifi && (
            <Field id="as-ssid" label={tr("Nom du Wi-Fi (SSID)")}>
              <Input
                value={ssid}
                onChange={(e) => {
                  setSsidTouched(true);
                  setSsid(e.target.value);
                }}
                placeholder={tr("Identique au nom du hotspot")}
              />
            </Field>
          )}
          <Field id="as-dns" label={tr("Domaine du portail")}>
            <Input
              value={dnsName}
              onChange={(e) => {
                setDnsTouched(true);
                setDnsName(e.target.value);
                setDomainCheck(null);
              }}
              onBlur={(e) => verifyDomain(e.target.value)}
              placeholder="mirador.ci"
            />
          </Field>
        </div>
        {names && (
          <div className="flex flex-wrap items-center gap-2">
            {hasWifi && (
              <>
                <span className="text-xs text-ink-soft">{tr("Noms de Wi-Fi proposés :")}</span>
                {names.variants.map((variant) => (
                  <button
                    key={variant}
                    type="button"
                    aria-pressed={ssid === variant}
                    onClick={() => {
                      setSsidTouched(true);
                      setSsid(variant);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      ssid === variant
                        ? "border-ink bg-clay font-medium text-ink"
                        : "border-line text-ink-soft hover:border-ink"
                    }`}
                  >
                    {variant}
                  </button>
                ))}
              </>
            )}
            {namesChanged && (
              <button type="button" onClick={regenerateNames} className="btn btn-sm btn-outline">
                {tr("Régénérer les noms automatiquement")}
              </button>
            )}
          </div>
        )}
        {(domainSuggestions.length > 0 || domainChecking || domainCheck) && (
          <div className="flex flex-wrap items-center gap-2">
            {domainSuggestions.length > 0 && (
              <span className="text-xs text-ink-soft">{tr("Domaines proposés :")}</span>
            )}
            {domainSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                aria-pressed={dnsName === suggestion}
                onClick={() => {
                  setDnsTouched(true);
                  setDnsName(suggestion);
                  verifyDomain(suggestion);
                }}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  dnsName === suggestion
                    ? "border-ink bg-clay font-medium text-ink"
                    : "border-line text-ink-soft hover:border-ink"
                }`}
              >
                {suggestion}
              </button>
            ))}
            <div role="status" className="basis-full text-xs empty:hidden">
              {domainChecking ? (
                <span className="text-ink-soft">{tr("Vérification sur internet…")}</span>
              ) : domainCheck?.domain === dnsName.trim() ? (
                <span className={domainCheck.status === "taken" ? "text-warn" : "text-ok"}>
                  {domainCheck.status === "taken"
                    ? tr("Ce domaine existe déjà sur internet : vos clients ne pourraient plus atteindre le vrai site depuis le hotspot. Utilisable seulement s’il vous appartient.")
                    : domainCheck.status === "free"
                      ? tr("Libre : ce nom ne pointe nulle part, il ne masquera aucun site.")
                      : tr("Impossible de vérifier ce nom pour le moment.")}
                </span>
              ) : null}
            </div>
          </div>
        )}
        <div className="flex flex-col items-start justify-between gap-x-4 gap-y-2 rounded-lg bg-clay px-3 py-2.5 text-ink-soft sm:flex-row sm:items-center">
          <p className="text-sm">
            {tr("Réseau :")}{" "}
            <span className="font-medium tabular-nums text-ink">
              {hotspotAddress}/{hotspotPrefixBits}
            </span>
            {subnet ? ` · ${tr(getImpactNote(hotspotPrefixBits))}` : ""}
          </p>
          <button type="button" onClick={onBack} className="btn btn-sm btn-outline shrink-0">
            {tr("Modifier à l'étape 2")}
          </button>
        </div>
      </Section>

      {/* ── Forfaits (pré-remplis depuis la page Forfaits) ───────────── */}
      <Section
        title={tr("Forfaits")}
        hint={tr("Repris de vos forfaits actifs. Ceux que vous ajoutez ici rejoignent la page Forfaits.")}
      >
        {customProfiles.length === 0 ? (
          <p className="text-sm text-ink-soft">
            {tr("Aucun forfait. Ajoutez-en au moins un, par exemple 1 jour à 500 XOF.")}
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {customProfiles.map((profile) => (
              <li
                key={profile.name}
                className="flex items-center rounded-lg border border-line bg-paper pl-3 text-sm font-medium text-ink"
              >
                {trDuration(tr, profile.label)}
                <button
                  type="button"
                  onClick={() => removeCustomProfile(profile.name)}
                  title={tr("Retirer ce forfait")}
                  aria-label={tr("Retirer le forfait {0}", [trDuration(tr, profile.label)])}
                  className="grid h-9 w-9 place-items-center text-ink-soft transition-colors hover:text-err"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
          <Field id="as-duree" label={tr("Durée")} className="sm:w-20">
            <Input type="number" min={1} value={customAmount} onChange={(e) => setCustomAmount(e.target.value)} />
          </Field>
          <Field id="as-unite" label={tr("Unité")} className="sm:w-32">
            <Select value={customUnit} onChange={(e) => setCustomUnit(e.target.value as DurationUnit)}>
              {DURATION_UNIT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {tr(opt.label)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="as-prix" label={tr("Prix (XOF)")} className="sm:w-28">
            <Input type="number" min={0} value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} placeholder="0" />
          </Field>
          <Field id="as-variante" label={tr("Variante")} className="sm:w-28">
            <Input value={customVariant} onChange={(e) => setCustomVariant(e.target.value)} placeholder="TV-PC" />
          </Field>
          <Field id="as-envoi" label={tr("Envoi (Mbps)")} className="sm:w-28">
            <Input type="number" min={1} value={customUpload} onChange={(e) => setCustomUpload(e.target.value)} placeholder={tr("Illimité")} />
          </Field>
          <Field id="as-reception" label={tr("Réception (Mbps)")} className="sm:w-32">
            <Input type="number" min={1} value={customDownload} onChange={(e) => setCustomDownload(e.target.value)} placeholder={tr("Illimité")} />
          </Field>
          <button type="button" onClick={addCustomProfile} className="btn btn-md btn-outline col-span-2">
            <Plus className="h-4 w-4" />
            {tr("Ajouter")}
          </button>
        </div>
        <p className="text-xs text-ink-soft">
          {tr("Variante et débit sont facultatifs. Pour limiter le débit, remplissez l'envoi et la réception.")}
          {customVariant.trim() && Number(customAmount) > 0 && (
            <>
              {" "}
              {tr("Nom du forfait :")}{" "}
              <span className="font-mono text-ink">
                {buildCustomProfileName(Number(customAmount), customUnit, customVariant)}
              </span>
            </>
          )}
        </p>
        {customProfileError && <p role="alert" className="text-sm text-err">{customProfileError}</p>}
      </Section>

      {/* ── Portail captif ────────────────────────────────────────────── */}
      <Section title={tr("Portail captif")} hint={tr("La page où vos clients choisissent un forfait et paient.")}>
        <Option
          checked={installCaptivePortal}
          onChange={setInstallCaptivePortal}
          title={tr("Installer le portail captif")}
          text={tr("Forfaits, paiement mobile money et vendeurs agréés. Sinon, la page de connexion de RouterOS reste en place.")}
        />
        {installCaptivePortal && packageTemplates.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            <Field id="as-modele" label={tr("Modèle de portail")} className="w-full sm:w-80">
              <Select value={selectedTemplateId ?? ""} onChange={(e) => setSelectedTemplateId(e.target.value)}>
                {selectedTemplateId === null && <option value="">{tr("Portail par défaut")}</option>}
                {packageTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                    {tpl.isDefault ? tr(" (par défaut)") : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Link
              href={`/admin/settings/captive-templates?retour=${routerId}`}
              className="btn btn-md btn-ghost"
            >
              {tr("Importer un modèle")}
            </Link>
          </div>
        )}
        {installCaptivePortal && (
          <Disclosure
            title={tr("Contact et vendeurs")}
            hint={
              [
                portalSupportWhatsapp.trim() && tr("WhatsApp {0}", [portalSupportWhatsapp.trim()]),
                portalSupportPhone.trim() && tr("Téléphone {0}", [portalSupportPhone.trim()]),
                portalVendors.length > 0 &&
                  `${portalVendors.length} vendeur${portalVendors.length > 1 ? "s" : ""}`,
              ]
                .filter(Boolean)
                .join(" · ") || tr("Facultatif : affichés à vos clients sur le portail.")
            }
          >
            <div className="flex flex-col gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="as-whatsapp" label={tr("WhatsApp d'assistance")}>
                  <Input
                    type="tel"
                    value={portalSupportWhatsapp}
                    onChange={(e) => setPortalSupportWhatsapp(e.target.value)}
                    placeholder="+225 00 00 00 00 00"
                  />
                </Field>
                <Field id="as-telephone" label={tr("Téléphone d'assistance")}>
                  <Input
                    type="tel"
                    value={portalSupportPhone}
                    onChange={(e) => setPortalSupportPhone(e.target.value)}
                    placeholder="+225 00 00 00 00 00"
                  />
                </Field>
              </div>
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="text-sm font-semibold text-ink">{tr("Vendeurs agréés")}</h4>
                  <button
                    type="button"
                    onClick={() =>
                      setPortalVendors((prev) => [...prev, { name: "", location: "", phone: "" }])
                    }
                    className="btn btn-sm btn-outline"
                  >
                    <Plus className="h-4 w-4" />
                    {tr("Ajouter un vendeur")}
                  </button>
                </div>
                {portalVendors.length === 0 && (
                  <p className="text-sm text-ink-soft">
                    {tr("Aucun vendeur : la partie « Retrouver mon code » du portail restera vide.")}
                  </p>
                )}
                {portalVendors.map((v, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ["name", tr("Nom du vendeur"), tr("Nom du vendeur")],
                          ["location", tr("Quartier ou ville"), tr("Quartier ou ville")],
                          ["phone", tr("Téléphone du vendeur"), "+225 07 00 00 00 00"],
                        ] as const
                      ).map(([key, label, placeholder]) => (
                        <Input
                          key={key}
                          aria-label={`${label} ${i + 1}`}
                          value={v[key]}
                          onChange={(e) =>
                            setPortalVendors((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, [key]: e.target.value } : x)),
                            )
                          }
                          placeholder={placeholder}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPortalVendors((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={tr("Retirer le vendeur {0}", [v.name || i + 1])}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink-soft hover:bg-err-soft hover:text-err"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </Disclosure>
        )}
      </Section>

      {/* ── MikHmon : décision automatique, avertissements ciblés ────── */}
      <Section title="MikHmon" hint={tr("L'outil de vente de tickets, installé dans le routeur.")}>
        {containerBlockedReason === "architecture" && (
          <p className="text-sm text-ink-soft">
            {tr("Ce modèle ne peut pas faire tourner MikHmon. Seul le hotspot sera installé.")}
          </p>
        )}
        {archSupportsContainers && (
          <div className="grid gap-3 md:grid-cols-2">
            <Option
              checked={!skipMikhmon}
              onChange={(oui) => setSkipMikhmon(!oui)}
              title={tr("Installer MikHmon")}
              text={tr("Décochez pour poser seulement le hotspot.")}
            />
            {!skipMikhmon && !detected?.model?.noUsbPort && (
              <Option
                checked={hasUsbStorage}
                onChange={(oui) => {
                  setUsbTouched(true);
                  setHasUsbStorage(oui);
                }}
                title={tr("Clé USB branchée")}
                text={
                  detected?.hasUsbStorage && !usbTouched
                    ? tr("Détectée sur le routeur.")
                    : tr("À cocher si une clé est sur le routeur.")
                }
              />
            )}
          </div>
        )}

        {usbToErase && (
          <div className="rounded-xl border border-warn/30 bg-warn-soft p-4 text-sm text-warn">
            <p className="font-semibold">
              {tr("La clé ")}{usbToErase.slot}{tr(" n'est pas en ext4 (")}{usbToErase.fs || tr("format inconnu")}).
            </p>
            <p className="mt-1">
              {tr("MikHmon ne peut pas s'y installer sans l'effacer. Pour garder ses fichiers, retirez-la du routeur puis relisez-le.")}
            </p>
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 font-medium text-ink">
              <input
                type="checkbox"
                checked={formatUsb}
                onChange={(e) => setFormatUsb(e.target.checked)}
                className="h-4 w-4 shrink-0"
              />
              {tr("J'accepte que tout le contenu de cette clé soit effacé.")}
            </label>
            <button type="button" onClick={revalidateDetection} disabled={revalidating} className="btn btn-sm btn-outline mt-2">
              {tr("Relire le routeur")}
            </button>
          </div>
        )}

        {mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage && (
          <p role="status" className="rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
            {tr("La mémoire de ce modèle est trop petite pour MikHmon. Branchez une clé USB et cochez la case, ou décochez « Installer MikHmon ».")}
          </p>
        )}

        {archSupportsContainers && containerBlockedReason === "device-mode" && !skipMikhmon && (
          <div className="rounded-xl border border-warn/30 bg-warn-soft p-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-sm font-semibold text-warn">
                {tr("Les conteneurs sont verrouillés sur ce routeur.")}
              </p>
              <button
                type="button"
                onClick={revalidateDetection}
                disabled={revalidating}
                className="btn btn-sm btn-outline shrink-0"
              >
                {revalidating ? tr("Vérification…") : tr("Vérifier à nouveau")}
              </button>
            </div>
            <p className="mt-2 text-sm text-warn">
              {tr("La commande ne suffit pas : confirmez aussi sur l'appareil dans les 10 minutes. La vérification se refait toutes les 15 secondes. Pour ne pas attendre, décochez « Installer MikHmon ».")}
            </p>
            <UnlockCommandBlock />
          </div>
        )}

        {mikhmonIncluded && <MikhmonModelPicker model={model} setModel={setModel} />}
      </Section>

      {/* ── Compte administrateur du portail ─────────────────────────── */}
      <Section title={tr("Votre accès")} hint={tr("Pour naviguer sur ce Wi-Fi sans acheter de forfait.")}>
        <Disclosure
          title={tr("Compte administrateur du portail")}
          hint={
            adminPortalUser.trim()
              ? `Identifiant : ${adminPortalUser.trim()}`
              : tr("Facultatif : laissez vide si vous n'en voulez pas.")
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="as-admin-user" label={tr("Identifiant")}>
              <Input
                autoComplete="off"
                value={adminPortalUser}
                onChange={(e) => setAdminPortalUser(e.target.value)}
                placeholder="admin"
              />
            </Field>
            <Field id="as-admin-pass" label={tr("Mot de passe")} hint={tr("Vide : le même que l'identifiant.")}>
              <Input
                autoComplete="off"
                value={adminPortalPassword}
                onChange={(e) => setAdminPortalPassword(e.target.value)}
              />
            </Field>
          </div>
        </Disclosure>
      </Section>

      {/* ── Récapitulatif ─────────────────────────────────────────────── */}
      <section className="rounded-xl bg-clay p-4 sm:p-5">
        <h3 className="text-base font-semibold text-ink">{tr("Avant de lancer")}</h3>
        <dl className="mt-3 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              [tr("Offre"), offer ? tr(offerLabel(offer, true)) : tr("À choisir")],
              [tr("Fournisseur internet"), tr(internetProvider(fournisseur)?.name ?? "À choisir")],
              [
                tr("Connexion internet"),
                wanMode === "dual"
                  ? tr("Partage de charge · {0}", [starlinkPair(starlinkCas)?.label])
                  : tr("Un seul WAN"),
              ],
              [
                "Hotspot",
                `${hotspotName || tr("À nommer")} · ${hotspotAddress}/${hotspotPrefixBits}`,
              ],
              [tr("Wi-Fi et domaine"), [hasWifi ? ssid : tr("Pas de Wi-Fi"), dnsName].filter(Boolean).join(" · ") || tr("D'après le nom du hotspot")],
              [
                tr("Forfaits ({0})", [customProfiles.length]),
                customProfiles.map((p) => trDuration(tr, p.label)).join(", ") || tr("Aucun, ajoutez-en au moins un"),
              ],
              [
                tr("Portail"),
                installCaptivePortal
                  ? (packageTemplates.find((t) => t.id === selectedTemplateId)?.name ??
                    tr("Portail par défaut"))
                  : tr("Page RouterOS"),
              ],
              ["MikHmon", mikhmonIncluded ? tr(mikhmonModel(model).label) : tr("Non installé")],
            ] as const
          ).map(([titre, valeur]) => (
            <div key={titre} className="min-w-0">
              <dt className="text-ink-soft">{titre}</dt>
              <dd className="break-words font-medium text-ink">{valeur}</dd>
            </div>
          ))}
        </dl>
        {totalFcfa !== null && (
          <p className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-4 text-sm text-ink">
            <span>{tr("À payer, une seule fois")}</span>
            <span className="text-xl font-bold tabular-nums">{formatFcfa(totalFcfa)}</span>
          </p>
        )}
        {launchBlocked && (
          <p id="as-blocage" role="status" className="mt-4 text-sm font-medium text-warn">
            {launchBlocked}
          </p>
        )}
      </section>

      <p role="status" className="mt-4 text-xs text-ink-soft empty:hidden">
        {draftSaved ? tr("Vos réglages sont enregistrés : vous pouvez fermer cette page et les retrouver sur un autre appareil.") : null}
      </p>

      <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:justify-between">
        <button
          type="button"
          onClick={onBack}
          className="btn btn-md btn-outline flex items-center justify-center sm:justify-start gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" />
          {tr("Précédent")}
        </button>
        <button
          type="button"
          disabled={!!launchBlocked}
          aria-describedby={launchBlocked ? "as-blocage" : undefined}
          onClick={() => launch()}
          className="btn btn-md btn-primary flex items-center justify-center gap-2"
        >
          {tr("Lancer l'auto-setup complet")}
        </button>
      </div>

      {/* Porte de monétisation manuelle (temporaire). */}
      {offer && (
        <AutoSetupPaywallModal
          open={paywallOpen}
          onClose={() => {
            setPaywallOpen(false);
            // Demande envoyée ou solde débité : le serveur s'en charge, on montre le suivi.
            if (submitted) onLaunch();
          }}
          routerId={routerId}
          supportsContainers={mikhmonIncluded}
          offer={offer}
          dualWan={wanMode === "dual"}
          latestStatus={gate?.latestStatus ?? null}
          onSubmitted={() => {
            setSubmitted(true);
            refreshGate();
          }}
        />
      )}
    </div>
  );
}
