// Contenu éditorial de la landing page — texte réel, pas de placeholder.

export type GeoIconName =
  | "billing"
  | "monitor"
  | "plug"
  | "cloud"
  | "users"
  | "growth"
  | "radius"
  | "agent"
  | "voucher"
  | "router"
  | "wifi"
  | "globe";

export const vendors = [
  "MikroTik",
  "Ruijie Reyee",
  "TP-Link",
  "Ubiquiti UniFi",
  "Cambium Networks",
  "Cisco",
  "D-Link",
  "Huawei",
] as const;

export const painPoints = [
  {
    fix: "Provisionnement automatique",
    pain: "Fini la création manuelle des utilisateurs PPPoE et des vouchers.",
  },
  {
    fix: "Facturation centralisée",
    pain: "Fini le suivi des paiements sur tableurs et outils éparpillés.",
  },
  {
    fix: "Tableau de bord unifié",
    pain: "Fini les pertes de revenus faute de visibilité en temps réel.",
  },
] as const;

export const quickFeatures: {
  title: string;
  description: string;
  icon: GeoIconName;
  span: string; // colonnes lg de la grille asymétrique
  featured?: boolean;
}[] = [
  {
    title: "Facturation hotspot intelligente",
    description:
      "Vendez des forfaits à la durée ou aux données, acceptez le mobile money, et voyez vos revenus arriver sur votre tableau de bord en temps réel.",
    icon: "billing",
    span: "lg:col-span-7",
    featured: true,
  },
  {
    title: "Surveillance réseau en temps réel",
    description:
      "Suivez le temps de fonctionnement, les utilisateurs actifs, la charge CPU et mémoire de chaque routeur, instantanément.",
    icon: "monitor",
    span: "lg:col-span-5",
  },
  {
    title: "Intégration en un clic",
    description:
      "Connectez n'importe quel routeur MikroTik RouterOS avec un seul script d'installation.",
    icon: "plug",
    span: "lg:col-span-4",
  },
  {
    title: "Gestion depuis le cloud",
    description:
      "Gérez tous vos sites et routeurs depuis un seul tableau de bord central.",
    icon: "cloud",
    span: "lg:col-span-4",
  },
  {
    title: "Utilisateurs automatisés",
    description:
      "Provisionnez, expirez et facturez automatiquement les utilisateurs hotspot et PPPoE.",
    icon: "users",
    span: "lg:col-span-4",
  },
  {
    title: "Solutions FAI évolutives",
    description:
      "Passez d'un simple hotspot à un FAI multi-sites sans changer d'outils.",
    icon: "growth",
    span: "lg:col-span-12",
  },
];

export const processSteps: {
  title: string;
  description: string;
}[] = [
  {
    title: "Connexion instantanée",
    description:
      "Connectez n'importe quel routeur MikroTik en un seul script. Aucune configuration manuelle, aucun technicien sur site.",
  },
  {
    title: "Provisionnement automatique",
    description:
      "Vos utilisateurs hotspot et PPPoE sont créés, limités et expirés automatiquement, sans intervention manuelle.",
  },
  {
    title: "Paiement encaissé",
    description:
      "Mobile money ou carte bancaire : chaque forfait vendu est encaissé et inscrit dans vos ventes.",
  },
  {
    title: "Suivi en temps réel",
    description:
      "Uptime, charge, utilisateurs actifs : tout votre réseau, visible depuis un tableau de bord unique.",
  },
] as const;

export const platformFeatures: {
  title: string;
  description: string;
  icon: GeoIconName;
}[] = [
  {
    title: "Facturation automatisée complète",
    description:
      "Wave, Orange Money, MTN MoMo, Moov, Djamo ou carte bancaire : le client paie au portail et son ticket s'active tout seul.",
    icon: "billing",
  },
  {
    title: "Gestion avancée PPPoE et Hotspot",
    description:
      "Gérez facilement les utilisateurs PPPoE avec des quotas de données, des limites de débit et des profils personnalisés.",
    icon: "wifi",
  },
  {
    title: "Supervision du parc en temps réel",
    description:
      "Disponibilité, charge et clients connectés de chaque routeur, avec une alerte dès qu'un site tombe.",
    icon: "radius",
  },
  {
    title: "Système Agent et Point de Vente",
    description:
      "Notre fonctionnalité Agent unique permet à votre équipe de vendre des forfaits internet en espèces.",
    icon: "agent",
  },
  {
    title: "Analytique et rapports détaillés",
    description:
      "Surveillez la santé du réseau en temps réel, suivez l'utilisation des données et analysez la croissance de vos revenus.",
    icon: "growth",
  },
  {
    title: "Vouchers en quelques secondes",
    description:
      "Créez et imprimez des vouchers WiFi personnalisés en quelques secondes.",
    icon: "voucher",
  },
];

export const hardware: {
  name: string;
  description: string;
  icon: GeoIconName;
}[] = [
  {
    name: "MikroTik",
    description:
      "Intégration RouterOS approfondie : scripts d'installation automatiques, créateur de topologie visuelle, et synchronisation des profils hotspot/PPPoE.",
    icon: "router",
  },
  {
    name: "Ruijie Reyee",
    description:
      "Vos bornes Reyee branchées derrière un MikroTik : leurs clients se connectent par le portail captif et paient les mêmes forfaits. Les bornes elles-mêmes ne sont pas pilotées par SafeLinkHub.",
    icon: "wifi",
  },
  {
    name: "TP-Link",
    description:
      "Vos points d'accès Omada derrière un MikroTik servent leurs clients par le même portail et les mêmes forfaits. Leur configuration reste dans Omada.",
    icon: "monitor",
  },
  {
    name: "Ubiquiti UniFi",
    description:
      "Vos points d'accès UniFi derrière un MikroTik : clients servis par le portail, forfaits et sessions suivis dans SafeLinkHub. Le contrôleur UniFi garde leur configuration.",
    icon: "globe",
  },
];

// Les témoignages sont désormais de VRAIS avis soumis par les utilisateurs du
// site (table `testimonials`, modérés) — voir src/lib/testimonials/ et le
// composant Testimonials.tsx. Plus de faux témoignages en dur ici.
