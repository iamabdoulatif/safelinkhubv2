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

import { useEffect, useRef, useState, useMemo } from "react";
import Link from "next/link";
import { ArrowLeft, Box, Check, Copy, Plus, Trash2 } from "lucide-react";
import { getAutoSetupBillingStatus } from "@/lib/mikrotik/container-setup";
import {
  getAutoSetupGateConfigPublic,
  getAutoSetupGateStatus,
} from "@/lib/billing/auto-setup-authorization-actions";
import { formatFcfa } from "@/lib/billing/auto-setup-gate-config";
import { STARLINK_PAIRS, type DualWanForm } from "@/lib/mikrotik/dualwan-defaults";
import { dualWanEngineReady } from "@/lib/mikrotik/dualwan-actions";
import { listCaptiveTemplates, getRouterPortalBranding } from "@/lib/captive-templates/actions";
import { listActivePackages } from "@/lib/packages/actions";
import AutoSetupPaywallModal from "./AutoSetupPaywallModal";
import { checkDomainTaken } from "@/lib/net/domain-availability";
import { portalDomainSuggestions, ssidFromHotspotName } from "@/lib/net/portal-domain";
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
import PaywallCard from "@/components/billing/PaywallCard";
import { DEVICE_MODE_UNLOCK_COMMAND } from "@/lib/mikrotik/provisioning-commands";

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
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 rounded-lg bg-clay px-3 py-2.5">
      <p className="text-xs font-medium text-warn">
        Container verrouillé par le mode RouterOS — collez cette commande dans le terminal
        Winbox/SSH, puis confirmez en appuyant sur le bouton reset/mode (ou en
        débranchant/rebranchant l&apos;appareil) dans les 10 minutes :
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
          title="Copier la commande"
          className="absolute right-1.5 top-1.5 rounded-lg bg-slate-deep-line p-1.5 text-white hover:bg-slate-deep-line"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

export default function AutoSetupStep({
  onBack,
  onLaunch,
  routerId,
  hotspotBridge,
}: {
  onBack: () => void;
  // Passe à l'étape 4 (Installation) : c'est elle qui exécute
  // provisionHotspotStack — cette étape ne fait que valider, ouvrir le
  // paywall si besoin, puis y envoyer.
  onLaunch: () => void;
  routerId: string;
  hotspotBridge: { gatewayIp: string; subnetBits: number } | null;
}) {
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
    if (!ssidTouched && hasWifi) setSsid(ssidFromHotspotName(value));
    if (!dnsTouched) {
      setDnsName(portalDomainSuggestions(value)[0] ?? "");
      setDomainCheck(null);
    }
  }

  const [hasUsbStorage, setHasUsbStorage] = useState(false);
  const [usbTouched, setUsbTouched] = useState(false);
  const [model, setModel] = useState<MikhmonModel>("sf");
  const [skipMikhmon, setSkipMikhmon] = useState(false);
  // Liaison(s) internet : « uni » (une seule) ou « dual » (deux liens —
  // ex. Starlink + FAI — répartis en PCC + failover). Choisi ici, appliqué
  // automatiquement à l'étape 4 juste après le hotspot, sans attendre.
  const [wanMode, setWanMode] = useState<"uni" | "dual">("uni");
  // Quel couple d'antennes est branché : il fixe le ratio des seaux PCC.
  const [starlinkCas, setStarlinkCas] = useState<DualWanForm["cas"]>("cas1");
  // L'option n'est proposée que si le moteur qui la pose tourne — on ne
  // facture pas une configuration qui ne peut pas partir.
  const [moteur, setMoteur] = useState<{ ready: boolean; reason?: string } | null>(null);
  const [moteurEnCours, setMoteurEnCours] = useState(false);

  function choisirLiaison(mode: "uni" | "dual") {
    if (mode === "uni") {
      setWanMode("uni");
      return;
    }
    if (moteur?.ready) {
      setWanMode("dual");
      return;
    }
    setMoteurEnCours(true);
    dualWanEngineReady().then((r) => {
      setMoteurEnCours(false);
      setMoteur(r);
      setWanMode(r.ready ? "dual" : "uni");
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

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- hydratation ponctuelle au montage depuis sessionStorage (retour de paiement) ; l'init paresseux de useState provoquerait un mismatch d'hydratation SSR */
    try {
      const raw = sessionStorage.getItem(persistKey);
      if (raw) {
        const s = JSON.parse(raw) as Record<string, unknown>;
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
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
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
          usbTouched,
          mikhmonModel: model,
          skipMikhmon,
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
  }, [
    hydrated,
    persistKey,
    hotspotName,
    ssid,
    ssidTouched,
    dnsName,
    dnsTouched,
    hotspotAddress,
    networkClass,
    hotspotPrefixBits,
    hasUsbStorage,
    usbTouched,
    model,
    skipMikhmon,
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
    getAutoSetupBillingStatus(routerId, detected.supportsContainers).then((res) => {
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
    latestStatus: string | null;
  } | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [dualWanFcfa, setDualWanFcfa] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    getAutoSetupGateConfigPublic().then((c) => {
      if (!cancelled) setDualWanFcfa(c.dualWanOptionFcfa);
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
    if (!Number.isInteger(amount) || amount <= 0) return "Indiquez une durée entière supérieure à 0.";
    if (!Number.isInteger(price) || price < 0) return "Indiquez un prix entier (XOF) supérieur ou égal à 0.";
    const name = buildCustomProfileName(amount, unit, variant);
    if (nomsPris.current.has(name)) return `Un profil "${name}" existe déjà.`;
    // Débit optionnel (Mbps) : les deux doivent être renseignés et > 0 pour
    // poser une limite ; sinon aucune limite (débit du lien).
    if (
      (up !== undefined && (!Number.isFinite(up) || up <= 0)) ||
      (down !== undefined && (!Number.isFinite(down) || down <= 0))
    ) {
      return "Débit invalide : indiquez des valeurs (Mbps) supérieures à 0, ou laissez vide.";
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

  function launch() {
    // Porte de monétisation : si non autorisé (et pas superadmin), on ouvre
    // le modal de paiement au lieu de lancer. L'étape 4 (Installation) et le
    // serveur revérifient de toute façon — l'UI n'est qu'un raccourci.
    if (gate && !gate.superadmin && !gate.authorized) {
      setPaywallOpen(true);
      return "L'installation est à régler d'abord. Le paiement se fait à l'écran, je ne m'en occupe pas à la voix.";
    }
    onLaunch();
  }

  // Non superadmin → soumis à la porte de monétisation manuelle.
  const underManualGate = gate ? !gate.superadmin : false;

  /** Ce qui empêche le lancement : bouton grisé, et raison dite par Noura. */
  const launchBlocked = !hotspotBridge
    ? "Le réseau n'est pas configuré. Revenez à l'étape 2."
    : !hotspotName.trim()
      ? "Il manque le nom du hotspot."
      : !subnet
        ? "L'adresse du réseau n'est pas valide."
        : mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage
          ? "Ce modèle demande une clé USB pour MikHmon. Branchez-la, ou retirez MikHmon."
          : mikhmonIncluded && containerBlockedReason === "device-mode"
            ? "Les conteneurs sont verrouillés sur le routeur. Suivez la consigne à l'écran, ou retirez MikHmon."
            : // Sous la porte manuelle (non superadmin), le bouton reste cliquable même
              // sans solde wallet : le clic ouvre le paywall de paiement/demande. La
              // facturation wallet ne bloque que hors porte (superadmin/essai gratuit).
              !underManualGate && billing !== null && !billing.sufficientBalance
              ? "Le solde du portefeuille ne suffit pas. La recharge se fait à l'écran."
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
    bienvenue: hotspotName.trim()
      ? "La configuration est presque prête. Dites-moi ce qui reste à changer : le nom, les forfaits, le contact ou les vendeurs. Sinon, demandez-moi de lancer."
      : "Voici la configuration du hotspot. Quel nom voulez-vous lui donner ? Je proposerai le nom du Wi-Fi et le domaine.",
    etat: [
      `Réseau : ${hotspotAddress}/${hotspotPrefixBits}`,
      !hotspotBridge && "bridge manquant, à faire à l'étape 2",
      containerBlockedReason === "device-mode" && !skipMikhmon && "conteneurs verrouillés sur le routeur : confirmer par une coupure de courant, ou choisir « MikHmon : non »",
      mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage && "ce modèle demande une clé USB pour MikHmon",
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
      {
        id: "nom_hotspot",
        libelle: "Nom du hotspot",
        valeur: hotspotName,
        aide: "seule case obligatoire ; en majuscules avec des tirets, ex. MIRADOR-WIFI",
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
        libelle: "Liaison internet",
        valeur: wanMode === "dual" ? "deux antennes" : "une antenne",
        options: ["une antenne", "deux antennes"],
        aide: `« deux antennes » (dual WAN Starlink) est une option PAYANTE${dualWanFcfa !== null ? `, ${formatFcfa(dualWanFcfa)}` : ""} : même s'il dit avoir deux antennes, dis-lui d'abord le prix et attends son accord avant de la choisir`,
        ecrire: (valeur) => choisirLiaison(valeur === "deux antennes" ? "dual" : "uni"),
      },
      ...(archSupportsContainers
        ? [
            ouiNon("mikhmon", "Installer MikHmon", !skipMikhmon, (oui) => setSkipMikhmon(!oui)),
            ...(!skipMikhmon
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
        <div className="flex items-center gap-2 min-w-0">
          <Box className="h-5 w-5 shrink-0 text-ink" />
          <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-ink">
            Étape 3 : Auto-config
            <span className="hidden sm:inline"> {mikhmonIncluded ? "(Hotspot + MikHmon)" : "(Hotspot)"}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {billing?.unlimited ? (
            <TrialBadge active activeLabel="Compte illimité — Superadmin" />
          ) : (
            // Les badges de facturation wallet n'ont plus de sens sous la porte
            // manuelle (le paiement passe par la demande d'autorisation).
            !underManualGate &&
            billing &&
            (billing.isFree || billing.alreadyBilled) && (
              <TrialBadge
                active
                activeLabel={billing.alreadyBilled ? "Déjà configuré" : "1er routeur gratuit"}
              />
            )
          )}
          {underManualGate &&
            (gate?.authorized ? (
              <span className="rounded-full bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok">
                Accès autorisé
              </span>
            ) : (
              <span className="rounded-full bg-warn-soft px-2.5 py-1 text-xs font-medium text-warn">
                {gate?.latestStatus === "pending" ? "Demande en attente" : "Payant"}
              </span>
            ))}
        </div>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft max-w-3xl">
        Tout est pré-configuré : donnez un nom à votre hotspot, vérifiez le récapitulatif et
        lancez. Le script construit le hotspot, le portail captif, les profils voucher
        {mikhmonIncluded ? ", MikHmon" : ""} et les règles NAT, puis redémarre le routeur.
      </p>

      <div className="mt-4">
        <DetectedModelBadge routerId={routerId} onDetected={setDetected} />
      </div>

      {!hotspotBridge && (
        <p className="mt-3 rounded-lg bg-clay px-3 py-2 text-sm text-warn">
          Configurez d&apos;abord un bridge hotspot à l&apos;Étape 2 (Topologie réseau) — ses
          ports seront réutilisés ici, et le réseau choisi ci-dessous y sera resynchronisé.
        </p>
      )}

      {/* ── Réseau du hotspot : hérité de l'Étape 2, non ré-éditable ici ── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">Réseau du hotspot</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Défini à l&apos;Étape 2 (topologie / assignation des interfaces au bridge). Pour le
              changer, revenez à l&apos;étape précédente — plus besoin de le re-saisir ici.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="btn btn-sm btn-outline shrink-0"
          >
            Modifier à l&apos;Étape 2
          </button>
        </div>
        <p className="mt-3 rounded-lg bg-clay px-3 py-2.5 text-sm text-ink-soft">
          Passerelle :{" "}
          <span className="font-semibold text-ink">
            {hotspotAddress}/{hotspotPrefixBits}
          </span>
          {subnet ? ` — ${getImpactNote(hotspotPrefixBits)}` : ""}
        </p>
      </div>

      {/* ── Compte administrateur du portail (accès internet) ────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <p className="text-sm font-semibold text-ink">Compte administrateur du portail</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Optionnel — crée un identifiant pour vous connecter au WiFi via le portail sans acheter de
          forfait (accès internet illimité). Laissez vide si vous n&apos;en voulez pas.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="as-admin-user" className="mb-1.5 block text-sm font-medium text-ink-soft">
              Identifiant
            </label>
            <input
              id="as-admin-user"
              type="text"
              autoComplete="off"
              value={adminPortalUser}
              onChange={(e) => setAdminPortalUser(e.target.value)}
              placeholder="admin"
              className="w-full rounded-lg border border-line-soft px-3 py-2.5 text-sm focus:border-ink transition-colors"
            />
          </div>
          <div>
            <label htmlFor="as-admin-pass" className="mb-1.5 block text-sm font-medium text-ink-soft">
              Mot de passe
            </label>
            <input
              id="as-admin-pass"
              type="text"
              autoComplete="off"
              value={adminPortalPassword}
              onChange={(e) => setAdminPortalPassword(e.target.value)}
              placeholder="défaut : identique à l'identifiant"
              className="w-full rounded-lg border border-line-soft px-3 py-2.5 text-sm focus:border-ink transition-colors"
            />
          </div>
        </div>
      </div>

      {/* ── Identité du hotspot ─────────────────────────────────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="as-hotspot-name" className="mb-1.5 block text-sm font-medium text-ink-soft">
              Nom du hotspot
            </label>
            <input
              id="as-hotspot-name"
              value={hotspotName}
              onChange={(e) => onHotspotNameChange(e.target.value)}
              placeholder="MIRADOR-WIFI"
              className="w-full rounded-lg border border-line-soft px-3 py-2.5 text-sm placeholder:text-ink-soft/60 focus:border-ink transition-colors"
            />
          </div>
          {hasWifi && (
            <div>
              <label htmlFor="as-ssid" className="mb-1.5 block text-sm font-medium text-ink-soft">
                Nom du réseau Wi-Fi (SSID){" "}
                <span className="font-normal text-ink-soft/70">(facultatif)</span>
              </label>
              <input
                id="as-ssid"
                value={ssid}
                onChange={(e) => {
                  setSsidTouched(true);
                  setSsid(e.target.value);
                }}
                placeholder="Identique au nom du hotspot"
                className="w-full rounded-lg border border-line-soft px-3 py-2.5 text-sm placeholder:text-ink-soft/60 focus:border-ink transition-colors"
              />
            </div>
          )}
          <div>
            <label htmlFor="as-dns" className="mb-1.5 block text-sm font-medium text-ink-soft">
              Domaine du portail
            </label>
            <input
              id="as-dns"
              value={dnsName}
              onChange={(e) => {
                setDnsTouched(true);
                setDnsName(e.target.value);
                setDomainCheck(null);
              }}
              onBlur={(e) => verifyDomain(e.target.value)}
              placeholder="mirador.ci"
              className="w-full rounded-lg border border-line-soft px-3 py-2.5 text-sm placeholder:text-ink-soft/60 focus:border-ink transition-colors"
            />
            {domainSuggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {domainSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => {
                      setDnsTouched(true);
                      setDnsName(suggestion);
                      verifyDomain(suggestion);
                    }}
                    className={`rounded-full border px-2.5 py-1 font-mono text-xs transition-colors ${
                      dnsName === suggestion
                        ? "border-ok bg-ok/10 text-ink"
                        : "border-line-soft text-ink-soft hover:bg-clay"
                    }`}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
            {domainChecking && <p className="mt-1.5 text-xs text-ink-soft">Vérification sur internet…</p>}
            {!domainChecking && domainCheck?.domain === dnsName.trim() && (
              <p
                className={`mt-1.5 text-xs leading-5 ${
                  domainCheck.status === "taken" ? "text-warn" : "text-ok"
                }`}
              >
                {domainCheck.status === "taken"
                  ? "Ce domaine existe déjà sur internet : vos clients ne pourraient plus atteindre le vrai site depuis le hotspot. Utilisable seulement s’il vous appartient."
                  : domainCheck.status === "free"
                    ? "Libre : ce nom ne pointe nulle part, il ne masquera aucun site."
                    : "Impossible de vérifier ce nom pour le moment."}
              </p>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm text-ink-soft/80">
          {hasWifi
            ? "SSID et domaine se remplissent automatiquement depuis le nom du hotspot — modifiez-les seulement si besoin."
            : "Ce modèle n'a pas de Wi-Fi — le domaine se remplit automatiquement depuis le nom du hotspot, le SSID est ignoré."}
        </p>
      </div>

      {/* ── MikHmon : décision automatique, avertissements ciblés ────── */}
      {containerBlockedReason === "architecture" && (
        <p className="mt-4 rounded-lg bg-clay px-3 py-2 text-sm text-warn">
          Container indisponible sur cet appareil (architecture non compatible) — MikHmon sera
          ignoré, seul le hotspot sera configuré.
        </p>
      )}

      {archSupportsContainers && containerBlockedReason === "device-mode" && !skipMikhmon && (
        <div className="mt-5 rounded-lg border border-warn/30 bg-clay p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm font-medium text-warn">
              Container verrouillé par le mode RouterOS sur cet appareil.
            </p>
            <button
              type="button"
              onClick={revalidateDetection}
              disabled={revalidating}
              className="shrink-0 rounded-lg border border-warn px-3 py-1.5 text-sm font-medium text-warn hover:bg-clay disabled:opacity-50 transition-colors"
            >
              {revalidating ? "Vérification…" : "Relancer la vérification"}
            </button>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-warn/80">
            La commande seule ne suffit pas — confirmez aussi physiquement (bouton reset, ou
            débrancher/rebrancher) dans les 10 minutes. Re-vérification automatique toutes les
            15 s. Le lancement reste bloqué tant que ce n&apos;est pas confirmé — ou cochez
            « Ignorer MikHmon » ci-dessous pour configurer le hotspot sans attendre.
          </p>
          <UnlockCommandBlock />
        </div>
      )}

      {archSupportsContainers && (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-lg border border-line-soft px-3 py-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={skipMikhmon}
              onChange={(e) => setSkipMikhmon(e.target.checked)}
              className="h-4 w-4 rounded border-line-soft"
            />
            Ignorer MikHmon pour cette installation
          </label>
          {!skipMikhmon && (
            <label className="flex items-center gap-2 rounded-lg border border-line-soft px-3 py-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={hasUsbStorage}
                onChange={(e) => {
                  setUsbTouched(true);
                  setHasUsbStorage(e.target.checked);
                }}
                className="h-4 w-4 rounded border-line-soft"
              />
              Le routeur a une clé USB branchée
              {detected?.hasUsbStorage && !usbTouched && (
                <span className="rounded-full bg-clay px-2 py-0.5 text-xs font-medium text-ok">
                  détectée
                </span>
              )}
            </label>
          )}
        </div>
      )}

      {mikhmonIncluded && (
        <MikhmonModelPicker model={model} setModel={setModel} />
      )}

      {mikhmonIncluded && requiresUsbForContainer && !hasUsbStorage && (
        <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-xs text-warn">
          Ce modèle a besoin d&apos;une clé USB pour MikHmon (flash interne insuffisante) —
          branchez-en une et cochez la case, ou cochez « Ignorer MikHmon ».
        </p>
      )}

      {/* ── Profils voucher (pré-remplis depuis les Forfaits) ─────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <p className="text-sm font-semibold text-ink">Profils voucher</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Pré-remplis depuis vos forfaits actifs — chaque profil est créé sur le routeur avec
          expiration automatique, et les nouveaux sont synchronisés sur la page Forfaits.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {customProfiles.length === 0 && (
            <p className="text-sm text-ink-soft italic">
              Aucun profil — créez-en au moins un ci-dessous (ex : 1 jour, 500 XOF).
            </p>
          )}
          {customProfiles.map((profile) => (
            <span
              key={profile.name}
              className="flex items-center gap-1.5 rounded-lg border border-ok bg-clay px-3 py-1.5 text-sm font-medium text-ok"
            >
              {profile.label}
              <button
                type="button"
                onClick={() => removeCustomProfile(profile.name)}
                title="Retirer ce profil"
                aria-label={`Retirer le profil ${profile.label}`}
                className="text-ok hover:text-ink transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-soft">Durée</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                aria-label="Durée du profil"
                className="w-20 rounded-lg border border-line-soft px-2 py-1.5 text-sm focus:border-ink"
              />
              <select
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value as DurationUnit)}
                aria-label="Unité de durée"
                className="rounded-lg border border-line-soft px-2 py-1.5 text-sm focus:border-ink"
              >
                {DURATION_UNIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-soft">
              Variante <span className="font-normal text-ink-soft/70">(facultatif)</span>
            </label>
            <input
              value={customVariant}
              onChange={(e) => setCustomVariant(e.target.value)}
              placeholder="TV-PC"
              className="w-28 rounded-lg border border-line-soft px-2 py-1.5 text-sm placeholder:text-ink-soft/60 focus:border-ink"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-soft">Prix (XOF)</label>
            <input
              type="number"
              min={0}
              value={customPrice}
              onChange={(e) => setCustomPrice(e.target.value)}
              placeholder="0"
              className="w-24 rounded-lg border border-line-soft px-2 py-1.5 text-sm focus:border-ink"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-soft">
              Débit ↑/↓ (Mbps)
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                value={customUpload}
                onChange={(e) => setCustomUpload(e.target.value)}
                placeholder="↑"
                aria-label="Débit montant (Mbps)"
                className="w-16 rounded-lg border border-line-soft px-2 py-1.5 text-sm focus:border-ink"
              />
              <span className="text-ink-soft">/</span>
              <input
                type="number"
                min={1}
                value={customDownload}
                onChange={(e) => setCustomDownload(e.target.value)}
                placeholder="↓"
                aria-label="Débit descendant (Mbps)"
                className="w-16 rounded-lg border border-line-soft px-2 py-1.5 text-sm focus:border-ink"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={addCustomProfile}
            className="btn btn-sm btn-outline flex items-center gap-1"
          >
            <Plus className="h-3.5 w-3.5" />
            Ajouter
          </button>
        </div>
        <p className="mt-2 text-xs text-ink-soft">
          Débit facultatif : laissez vide pour un accès au débit du lien (illimité). Renseignez
          les deux pour limiter (ex. 5 / 10).
        </p>
          {customVariant.trim() && Number(customAmount) > 0 && (
            <p className="mt-1 text-xs text-ink-soft">
              Profil créé sous le nom{" "}
              <span className="font-mono text-ink">
                {buildCustomProfileName(Number(customAmount), customUnit, customVariant)}
              </span>
              .
            </p>
          )}
        {customProfileError && <p className="mt-2 text-sm text-err">{customProfileError}</p>}
      </div>

      {/* ── Portail captif ────────────────────────────────────────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <label className="flex items-start gap-3 text-sm text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={installCaptivePortal}
            onChange={(e) => setInstallCaptivePortal(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-line-soft accent-brand"
          />
          <span>
            <span className="block font-semibold">Installer le portail captif</span>
            <span className="mt-1 block text-sm leading-relaxed text-ink-soft">
              Remplace la page de connexion RouterOS par le portail captif (plans, paiement
              mobile money, vendeurs agréés).
            </span>
          </span>
        </label>
        {installCaptivePortal && packageTemplates.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-line-soft pt-4">
            <p className="text-sm text-ink-soft">
              Choisissez le portail à installer — importez les vôtres depuis{" "}
              <Link
                href={`/admin/settings/captive-templates?retour=${routerId}`}
                className="font-medium text-brand-deep underline hover:text-ink transition-colors"
              >
                Paramètres → Portail captif
              </Link>
              .
            </p>
            <div className="space-y-2">
              {packageTemplates.map((tpl) => (
                <label key={tpl.id} className="flex items-center gap-2.5 rounded-lg border border-line-soft px-3 py-2.5 text-sm text-ink hover:bg-clay cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="captive-template"
                    checked={selectedTemplateId === tpl.id}
                    onChange={() => setSelectedTemplateId(tpl.id)}
                    className="h-4 w-4 border-line-soft accent-brand"
                  />
                  <span className="font-medium">{tpl.name}</span>
                  {tpl.isDefault && (
                    <span className="rounded-full bg-clay px-2 py-0.5 text-xs font-medium text-warn">
                      Par défaut
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>
        )}

        {installCaptivePortal && (
          <div className="mt-4 space-y-4 border-t border-line-soft pt-4">
            {/* Contact support / paiement (injecté dans le pied du portail). */}
            <div>
              <h3 className="text-sm font-semibold text-ink">Contact affiché sur le portail</h3>
              <p className="mt-0.5 text-xs text-ink-soft">
                WhatsApp / téléphone d&apos;assistance montrés au client. Laissez vide pour ne pas
                les afficher. Les logos des moyens de paiement (Wave, Orange, MTN, Moov, carte)
                sont ajoutés automatiquement.
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={portalSupportWhatsapp}
                  onChange={(e) => setPortalSupportWhatsapp(e.target.value)}
                  placeholder="WhatsApp — +225 00 00 00 00 00"
                  className="w-full rounded-lg border border-line-soft px-3 py-2 text-sm placeholder:text-ink-soft focus:border-ink"
                />
                <input
                  value={portalSupportPhone}
                  onChange={(e) => setPortalSupportPhone(e.target.value)}
                  placeholder="Téléphone — +225 00 00 00 00 00"
                  className="w-full rounded-lg border border-line-soft px-3 py-2 text-sm placeholder:text-ink-soft focus:border-ink"
                />
              </div>
            </div>

            {/* Espaces vendeurs (« Retrouver mon code » — vendeurs agréés). */}
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">Espaces vendeurs</h3>
                <button
                  type="button"
                  onClick={() =>
                    setPortalVendors((prev) => [...prev, { name: "", location: "", phone: "" }])
                  }
                  className="flex items-center gap-1 rounded-lg border border-line-soft px-2 py-1 text-xs font-medium text-ink-soft hover:bg-clay"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ajouter
                </button>
              </div>
              {portalVendors.length === 0 ? (
                <p className="mt-1 text-xs text-ink-soft">
                  Aucun vendeur — la section « Retrouver mon code » restera vide.
                </p>
              ) : (
                <div className="mt-2 space-y-3">
                  {portalVendors.map((v, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-line-soft p-3">
                      <div className="flex-1 space-y-2">
                        <input
                          value={v.name}
                          onChange={(e) =>
                            setPortalVendors((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)),
                            )
                          }
                          placeholder="Nom du vendeur"
                          className="w-full rounded-lg border border-line-soft px-2 py-1.5 text-sm placeholder:text-ink-soft focus:border-ink"
                        />
                        <input
                          value={v.location}
                          onChange={(e) =>
                            setPortalVendors((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, location: e.target.value } : x)),
                            )
                          }
                          placeholder="Quartier / ville"
                          className="w-full rounded-lg border border-line-soft px-2 py-1.5 text-sm placeholder:text-ink-soft focus:border-ink"
                        />
                        <input
                          value={v.phone}
                          onChange={(e) =>
                            setPortalVendors((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, phone: e.target.value } : x)),
                            )
                          }
                          placeholder="+225 07 00 00 00 00"
                          className="w-full rounded-lg border border-line-soft px-2 py-1.5 text-sm placeholder:text-ink-soft focus:border-ink"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setPortalVendors((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label="Retirer ce vendeur"
                        className="rounded-lg border border-err p-1.5 text-err hover:bg-err-soft"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Liaison internet ─────────────────────────────────────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-paper p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-ink">Liaison internet</h3>
        <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">
          Deux antennes Starlink peuvent être réparties par PCC, avec bascule automatique si
          l&apos;une tombe. La configuration part juste après le hotspot, à l&apos;étape suivante.
        </p>
        <div className="mt-3 space-y-2">
          {(
            [
              ["uni", "Une seule antenne", "Le lien détecté à l'étape 2 — cas courant."],
              [
                "dual",
                dualWanFcfa !== null
                  ? `Deux antennes (dual WAN) — ${formatFcfa(dualWanFcfa)}`
                  : "Deux antennes (dual WAN) — option payante",
                "Les deux antennes sont branchées maintenant (la seconde sur le port 2) ; sinon gardez une seule antenne, le dual WAN reste possible plus tard depuis la fiche routeur.",
              ],
            ] as const
          ).map(([value, titre, aide]) => (
            <label
              key={value}
              className="flex items-start gap-2.5 rounded-lg border border-line-soft px-3 py-2.5 text-sm text-ink hover:bg-clay cursor-pointer transition-colors"
            >
              <input
                type="radio"
                name="wan-mode"
                checked={wanMode === value}
                disabled={value === "dual" && moteurEnCours}
                onChange={() => choisirLiaison(value)}
                className="mt-0.5 h-4 w-4 border-line-soft accent-brand"
              />
              <span>
                <span className="block font-medium">{titre}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-ink-soft">{aide}</span>
              </span>
            </label>
          ))}
        </div>

        {moteurEnCours && (
          <p className="mt-2 text-xs text-ink-soft">Vérification du moteur de configuration…</p>
        )}
        {moteur && !moteur.ready && (
          <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-sm leading-relaxed text-warn">
            Le dual WAN est indisponible pour le moment : {moteur.reason}. L&apos;option n&apos;est
            donc pas facturée — l&apos;installation continue avec une seule antenne, et la
            répartition pourra être posée plus tard depuis la fiche routeur.
          </p>
        )}

        {wanMode === "dual" && (
          <div className="mt-4 space-y-2 border-t border-line-soft pt-4">
            <p className="text-sm text-ink-soft">
              Quel couple est branché ? La première antenne est celle du port 1 (le lien déjà en
              service) — c&apos;est elle qui fixe la répartition.
            </p>
            {STARLINK_PAIRS.map((p) => (
              <label
                key={p.cas}
                className="flex items-start gap-2.5 rounded-lg border border-line-soft px-3 py-2.5 text-sm text-ink hover:bg-clay cursor-pointer transition-colors"
              >
                <input
                  type="radio"
                  name="starlink-pair"
                  checked={starlinkCas === p.cas}
                  onChange={() => setStarlinkCas(p.cas)}
                  className="mt-0.5 h-4 w-4 border-line-soft accent-brand"
                />
                <span>
                  <span className="block font-medium">
                    {p.label}{" "}
                    <span className="font-mono text-xs text-ink-soft">({p.ratio})</span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-ink-soft">{p.aide}</span>
                </span>
              </label>
            ))}
            {!gate?.superadmin && (
              <p className="text-xs leading-relaxed text-ink-soft">
                Le supplément est ajouté au tarif de l&apos;auto-setup : un seul paiement pour
                toute l&apos;installation.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Ancien paywall wallet — masqué sous la porte manuelle (le paiement
          passe désormais par la demande d'autorisation superadmin). */}
      {!underManualGate && billing && !billing.isFree && !billing.alreadyBilled && (
        <div className="mt-4">
          <PaywallCard
            title="Configuration automatique payante"
            description={
              archSupportsContainers
                ? "Routeur compatible Container (Hotspot + MikHmon) — tarif plein."
                : "Routeur sans support Container (Hotspot seul) — tarif réduit."
            }
            feeCents={billing.feeCents}
            walletBalanceCents={billing.walletBalanceCents}
            sufficientBalance={billing.sufficientBalance}
          />
        </div>
      )}

      {/* ── Récapitulatif ─────────────────────────────────────────────── */}
      <div className="mt-5 rounded-lg border border-line-soft bg-clay p-4 sm:p-5">
        <p className="text-sm font-semibold text-ink mb-3">Récapitulatif avant lancement</p>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-sm">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-soft mb-1">Hotspot</dt>
            <dd className="font-semibold text-ink leading-snug">
              {hotspotName || "—"} · {hotspotAddress}/{hotspotPrefixBits}
              {!hotspotBridge && (
                <span className="block text-xs text-warn mt-0.5">bridge manquant à l&apos;Étape 2</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-soft mb-1">Wi-Fi / domaine</dt>
            <dd className="font-semibold text-ink leading-snug">
              {hasWifi ? ssid || "—" : "Pas de Wi-Fi"} · {dnsName || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-soft mb-1">MikHmon / portail</dt>
            <dd className="font-semibold text-ink leading-snug">
              {mikhmonIncluded ? mikhmonModel(model).label : "Ignoré"} ·{" "}
              {installCaptivePortal
                ? (packageTemplates.find((t) => t.id === selectedTemplateId)?.name ?? "Portail par défaut")
                : "Page RouterOS"}
            </dd>
          </div>
          <div className="sm:col-span-3 border-t border-line-soft pt-3 mt-1">
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-soft mb-1">
              Profils voucher ({customProfiles.length})
            </dt>
            <dd className="font-semibold text-ink leading-snug">
              {customProfiles.map((p) => p.label).join(", ") || "Aucun — ajoutez au moins un profil"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:justify-between">
        <button
          type="button"
          onClick={onBack}
          className="btn btn-md btn-outline flex items-center justify-center sm:justify-start gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" />
          Précédent
        </button>
        <button
          type="button"
          disabled={!!launchBlocked}
          onClick={() => launch()}
          className="btn btn-md btn-primary flex items-center justify-center gap-2"
        >
          Lancer l&apos;auto-setup complet
        </button>
      </div>

      {/* Porte de monétisation manuelle (temporaire). */}
      <AutoSetupPaywallModal
        open={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        routerId={routerId}
        supportsContainers={mikhmonIncluded}
        dualWan={wanMode === "dual"}
        latestStatus={gate?.latestStatus ?? null}
        onSubmitted={refreshGate}
      />
    </div>
  );
}
