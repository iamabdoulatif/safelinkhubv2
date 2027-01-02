// Dictionnaire FRANÇAIS — référence.
//
// C'est ce fichier qui définit la forme : `en.ts` est typé `Dictionary`, donc
// toute clé oubliée ou mal orthographiée en anglais devient une ERREUR DE
// COMPILATION. Sur 483 chaînes, c'est le seul garde-fou qui tienne — une
// relecture humaine laisse toujours passer une clé.
//
// Ce qui n'est PAS traduit, volontairement : les noms de marque (SafeLinkHub,
// MikroTik, Safecoin, Orange Money…), les identifiants techniques (PPPoE,
// RADIUS, WinBox), et les MONTANTS, qui viennent de la configuration de
// facturation et restent en XOF dans les deux langues.

export const fr = {
  nav: {
    servicesMenu: {
      label: "Services",
      vpnTitle: "VPN MikroTik",
      vpnText: "Tunnel chiffré vers chaque routeur, même derrière un CGNAT.",
      hotspotTitle: "Hotspot",
      hotspotText: "Portail captif, tickets et encaissement mobile money.",
      cameraTitle: "Caméra de surveillance",
      cameraText: "Installation de NVR, DVR et caméras Wi‑Fi.",
      firewallTitle: "FireWall",
      firewallText: "Filtrage, segmentation et protection du réseau.",
      all: "Voir tous les services",
    },
    services: "Services",
    vpn: "VPN",
    blog: "Blog",
    training: "Formations",
    search: "Rechercher",
    searchLabel: "Rechercher sur le site",
    shop: "Boutique",
    contact: "Contact",
    signIn: "Connexion",
    getStarted: "Commencer",
    dashboard: "Tableau de bord",
    openMenu: "Ouvrir le menu",
    closeMenu: "Fermer le menu",
    mainNav: "Navigation principale",
    mobileNav: "Navigation mobile",
    explore: "Découvrir",
    home: "SafeLinkHub — accueil",
    switchTo: "English",
    switchLabel: "Changer de langue",
  },
  announce: {
    trial: (days: number) => `Essai offert : ${days} jours d'accès distant`,
    detail: " — rien à payer, dès la création du compte.",
    cta: "Commencer",
    socials: "Réseaux sociaux",
  },
  hero: {
    eyebrow: "SafeLinkHub / Control layer",
    titleA: "Votre réseau. ",
    titleMark: "Sous contrôle.",
    lead: "Installez vos MikroTik, vendez vos tickets Wi‑Fi et encaissez en mobile money, depuis une seule console.",
    emailLabel: "Adresse e-mail professionnelle",
    emailPlaceholder: "vous@votre-reseau.ci",
    submit: "Créer mon compte",
    microcopy: (days: number) =>
      `Plan gratuit · ${days} jours d'accès distant offerts · rien à payer à l'inscription`,
    watch: "Voir le tableau de bord en 60 secondes",
    routerAlt: "Routeur MikroTik hAP ax³ supervisé par SafeLinkHub",
    // Phrases qui défilent sur le film du hero, au rythme du scroll.
    film: [
      { title: "Tout part du MikroTik.", text: "SafeLinkHub l'installe, puis le pilote : portail Wi‑Fi, forfaits et tickets.", parts: ["Capot", "Carte mère", "Boîtier", "Antennes Wi‑Fi", "Ports réseau"] },
      { title: "Votre passerelle garde sa place.", text: "Le reste de votre matériel ne change pas. SafeLinkHub s'occupe du MikroTik." },
      { title: "Deux connexions, un seul réseau.", text: "Le partage de charge répartit vos clients entre deux accès Internet." },
      { title: "Un port pour chaque usage.", text: "Caisse, bureaux, caméras, points d'accès : chaque câble a sa place." },
      { title: "Toute la baie, pièce par pièce.", text: "Tout ce que vos clients ne voient jamais, et qui les garde en ligne.", parts: ["Routeurs", "Brassage", "Stockage", "Onduleur"] },
      { title: "Et tout se remonte.", text: "Sauvegardez la configuration du routeur, et restaurez-la en cas de panne." },
      { title: "Chaque bureau connecté.", text: "Un lien par poste, et le hotspot sur une branche à part." },
      { title: "Un ticket, et la cour est en ligne.", text: "Le client paie en mobile money, son code arrive sur son téléphone." },
      { title: "Du premier port au dernier village.", text: "Une seule console pour tout votre parc." },
    ],
    scroll: "Faites défiler",
    filmUi: {
      skip: "Passer l'animation",
      steps: "Étapes du film",
    },
    cards: {
      routers: "Routeurs supervisés",
      routersSub: "parc total sur la plateforme",
      sessions: "Sessions en cours",
      sessionsSub: "sur les routeurs joignables",
      trial: "Essai offert",
      trialValue: (days: number) => `${days} jours`,
      trialSub: "accès distant, rien à payer",
      mobileMoney: "Moyens de paiement",
    },
    console: {
      title: "Mon parc SafeLinkHub",
      now: "3 zones en service, 142 clients connectés",
      action: "Ajouter un routeur",
      online: "En ligne",
      setup: "Configuration",
      caption: "Aperçu de la console, données fictives.",
    },
    compatible: "Compatible avec",
  },
  controlRoom: {
    cockpit: {
      aria: "Un réseau, un cockpit",
      eyebrow: "Un réseau, un cockpit",
      title: "Tout votre matériel derrière une seule couche de contrôle.",
      lead: "Le MikroTik tient le réseau ; SafeLinkHub le pilote. Les points d'accès branchés derrière lui passent par le même portail, les mêmes forfaits, la même supervision.",
      vendors: [
        { name: "MikroTik RouterOS", role: "Le cœur du réseau", points: ["Provisionnement automatique", "Hotspot, PPPoE et tickets", "Accès distant sécurisé"] },
        { name: "Ruijie Reyee", role: "Points d'accès et switches", points: ["Clients servis par le portail", "Mêmes forfaits, même encaissement", "Sessions suivies depuis le cockpit"] },
        { name: "TP-Link Omada", role: "Points d'accès et switches", points: ["Clients servis par le portail", "Mêmes forfaits, même encaissement", "Sessions suivies depuis le cockpit"] },
      ],
    },
    autopilot: {
      aria: "Les opérations qui avancent seules",
      eyebrow: "Les opérations qui avancent seules",
      title: "Ce que vous faisiez à la main tourne tout seul.",
      items: [
        { title: "Installation guidée", text: "Hotspot, PPPoE, forfaits et portail captif posés en une passe, depuis un ordinateur ou un téléphone." },
        { title: "Tickets Wi-Fi", text: "Des lots de codes générés et imprimés, vendus par vos agents ou directement sur le portail." },
        { title: "Mobile money", text: "Wave, Orange Money, MTN MoMo et Moov : le client paie, son code arrive, la vente est enregistrée." },
        { title: "Expiration automatique", text: "Chaque ticket se coupe à l'heure prévue. Plus de compte à fermer, plus d'accès qui traîne." },
      ],
    },
    sites: {
      aria: "Chaque site vous répond",
      eyebrow: "Chaque site vous répond",
      title: "Chaque routeur, chaque zone, en un coup d'œil.",
      lead: "Disponibilité, charge, clients connectés : le parc se lit d'un regard, et un site en panne se voit avant que vos clients ne vous appellent.",
      metrics: ["Disponibilité", "Processeur", "Mémoire", "Utilisateurs actifs", "Sauvegardes", "Accès distant sécurisé"],
    },
    console: {
      aria: "Ce que contient la console",
      title: "Tout se passe dans la même console.",
      marker: "même console",
      lead: "Ce sont les menus que vous retrouvez en vous connectant, rangés comme dans SafeLinkHub.",
      groups: [
        { name: "Réseau", items: [
          { name: "Routeurs", text: "État, charge et clients connectés de chaque MikroTik." },
          { name: "Atelier", text: "Un assistant en huit étapes compare avant et après, puis attend votre accord." },
          { name: "Sauvegardes", text: "Copier un routeur et le remettre sur un autre." },
          { name: "Accès distant", text: "WinBox, WebFig, SSH et MikHmon, sans vous déplacer." },
          { name: "Supervision", text: "Clients connectés et consommation, zone par zone." },
        ] },
        { name: "Vente", items: [
          { name: "Forfaits", text: "Durée, données, débit et prix de ce que vous vendez." },
          { name: "Tickets", text: "Générer, imprimer et suivre les codes d'accès." },
          { name: "Agents", text: "Ils vendent en espèces, la vente s'inscrit toute seule." },
          { name: "Roaming", text: "Un même ticket valable dans plusieurs zones." },
          { name: "MikHmon Online", text: "Votre MikHmon en ligne, relié par le tunnel." },
        ] },
        { name: "Finances", items: [
          { name: "Ventes", text: "Le total de chaque zone, en ligne et MikHmon réunis." },
          { name: "Transactions", text: "Chaque paiement, son moyen et son état." },
          { name: "Mes gains", text: "Vos soldes et le retrait vers votre mobile money." },
          { name: "Dépenses", text: "Ce que coûte le réseau, à côté de ce qu'il rapporte." },
        ] },
        { name: "Organisation", items: [
          { name: "Sites & agences", text: "Chaque routeur rangé dans son agence." },
          { name: "Membres", text: "Quatre rôles, et un accès limité aux bons sites." },
        ] },
      ],
    },
    noura: {
      aria: "Noura, l'assistante de SafeLinkHub",
      title: "Noura répond à vos clients. Et à vous.",
      lead: "L'assistante de SafeLinkHub écrit, parle et regarde les photos. Elle est sur le portail Wi‑Fi et dans votre console.",
      sides: [
        { name: "Sur le portail Wi-Fi", points: ["Retrouve un ticket perdu et dit s'il est encore valable", "Lit la photo d'un ticket ou d'un message d'erreur", "Vous transmet ce qu'elle ne peut pas régler", "Ne donne jamais internet sans code"] },
        { name: "Dans votre console", points: ["Cherche la panne avec vous, par écrit ou à la voix", "Lit vos photos et vos documents", "Propose la correction et n'agit qu'avec votre accord"] },
      ],
    },
    cameras: {
      aria: "Installation de caméras de sécurité",
      title: "Vos caméras, sur le même réseau.",
      lead: "Nous installons votre vidéosurveillance : choix du matériel, câblage, enregistreur et réglages. Trois montages, selon le lieu.",
      choose: "Choisir un montage",
      kinds: [
        { name: "NVR, caméras IP", text: "Chaque caméra passe par le réseau. Avec un switch PoE, un seul câble porte l'image et le courant.", fit: "Pour un site neuf ou un réseau déjà câblé." },
        { name: "DVR, caméras analogiques", text: "Chaque caméra arrive à l'enregistreur par son propre câble coaxial.", fit: "Pour garder un câblage coaxial déjà en place." },
        { name: "Caméra Wi‑Fi", text: "Une caméra seule, sans enregistreur : une prise, le Wi‑Fi, et l'image arrive sur votre téléphone.", fit: "Pour une boutique, une entrée ou une maison." },
      ],
      note: "Les images restent sur votre enregistreur ou dans l'application de la caméra : elles ne passent pas par la console SafeLinkHub.",
      cta: "Demander une installation",
    },
  },
  trust: {
    heading: "Ce que SafeLinkHub supprime",
  },
  intro: {
    title: "Un seul script à coller.\nLe reste, la plateforme s'en charge.",
    body: "Pas de technicien à envoyer sur site, pas de configuration RouterOS à écrire à la main. Vous collez le script d'installation dans le terminal du routeur : SafeLinkHub pose le hotspot, les profils de forfaits, le portail captif et le tunnel de supervision, puis commence à encaisser.",
    link: "Voir comment",
  },
  provisioning: {
    aria: "Provisionnement automatique",
    eyebrow: "Provisionnement",
    titleMark: "Provisionnez",
    titleRest: " sans y penser.",
    lead: "Chaque client acheté est créé, limité, facturé puis expiré tout seul. Vous ne touchez plus à Winbox pour vendre une journée d'internet.",
    points: [
      "Hotspot, PPPoE et profils de forfaits créés en une passe",
      "Portail captif installé et relié à vos tarifs",
      "Expiration et coupure automatiques à échéance",
      "Tunnel de supervision monté sans ouvrir de port",
    ],
    cta: "Connecter un routeur",
    cardTitle: "Installation en cours",
    steps: [
      "Connexion à l'API RouterOS",
      "Serveur hotspot + pool DHCP",
      "6 profils de forfaits posés",
      "Portail captif installé",
      "Tunnel de supervision monté",
    ],
    done: "Routeur prêt à vendre",
  },
  payments: {
    aria: "Moyens de paiement et retraits",
    eyebrow: "Paiements",
    title: "Vos clients paient comme ils veulent.",
    marker: "comme ils veulent",
    lead: "Au portail Wi‑Fi, le client choisit son moyen de paiement : l'app de son opérateur s'ouvre, il valide, son ticket s'active tout seul.",
    collectTitle: "Encaissement au portail",
    collectNote: "Mobile money, Djamo ou carte bancaire Visa / Mastercard (page sécurisée 3‑D Secure).",
    payoutTitle: "Retraits des organisateurs",
    payoutNote: "Demandez le retrait depuis la console, vers votre mobile money ou votre carte Djamo. Les frais s'affichent avant de valider.",
    card: "Carte bancaire",
  },
  process: {
    aria: "Comment ça marche",
    eyebrow: "Comment ça marche",
    title: "Du carton au premier encaissement.",
    mark: "premier encaissement",
  },
  demo: {
    fromPrice: (amount: string) => `dès ${amount} XOF`,
    trialValue: (days: number) => `${days} jours`,
    aria: "Démonstration produit",
    eyebrow: "Le produit",
    titleA: "Le tableau de bord qui pilote ",
    titleMark: "tout",
    lead: "Une console unique pour vos routeurs, vos forfaits et vos encaissements — et soixante secondes pour comprendre comment elle s'installe.",
    remoteAccess: "Accès distant",
    remoteAccessSub: "par service / mois",
    autoSetup: "Auto-setup routeur",
    autoSetupSub: "selon l'offre",
    trial: "Essai offert",
    trialSub: "accès distant gratuit dès la création du compte",
    nativeRouter: "Pilotage natif MikroTik RouterOS",
    included: "Portail captif et mobile money inclus",
    videoTitle: "SafeLinkHub × MikroTik en 60 secondes",
    openYoutube: "Ouvrir sur YouTube",
    playLabel: (title: string) => `Lire la vidéo : ${title}`,
    playHint: "La vidéo est chargée depuis YouTube. Rien n'est envoyé tant que vous ne la lancez pas.",
  },
  features: {
    aria: "Fonctionnalités",
    eyebrow: "Fonctionnalités",
    title: "Arrêtez de jongler. Faites grandir votre réseau.",
    mark: "grandir",
    lead: "Tout ce qu'un opérateur hotspot fait à la main, la plateforme le fait à sa place — et le facture.",
  },
  platform: {
    aria: "Plateforme complète",
    eyebrow: "La plateforme",
    title: "Une plateforme complète pour un contrôle total.",
    mark: "contrôle total",
    lead: "Facturation, portail captif, agents, analytique : les briques d'un FAI, sans en assembler aucune.",
  },
  hardware: {
    aria: "Compatibilité matérielle",
    titleA: "Pilotage natif MikroTik. ",
    titleMark: "Le reste",
    titleB: " de votre réseau suit.",
    lead: "SafeLinkHub pilote directement vos routeurs MikroTik. Vos points d'accès et switches d'autres marques restent en place derrière eux : leurs clients passent par le hotspot du MikroTik, donc par le même portail, les mêmes forfaits et la même supervision.",
    native: "Intégration native",
  },
  reseller: {
    aria: "Comptes utilisateur et revendeur",
    eyebrow: "Techniciens & revendeurs",
    title: "Vous en posez plusieurs par mois ?",
    mark: "plusieurs par mois",
    lead: "Le compte revendeur ramène l'installation d'un MikroTik à un prix d'intégrateur. Le pack se paie une fois par an et revient intégralement en crédit.",
    user: {
      name: "Utilisateur",
      tagline: "Un ou deux MikroTik par an",
      price: "Gratuit",
      priceNote: "Rien à payer à l'inscription",
      cta: "Créer un compte",
      points: (setup: string, mobileMoney: string, trialDays: number) => [
        `Installation à ${setup}, ou ${mobileMoney} avec Mobile Money`,
        "Premier routeur installé gratuitement",
        `${trialDays} jours d'accès distant offerts`,
        "Facturation mobile money et vouchers illimités",
      ],
    },
    pro: {
      name: "Technicien ou revendeur",
      tagline: "Plusieurs MikroTik par mois",
      priceNote: "par an — reversés en crédit sur votre portefeuille",
      cta: "Devenir revendeur",
      discount: (pct: number) => `Remise ${pct} %`,
      points: (quota: number, fee: string, normal: string) => [
        `${quota} installations à ${fee} au lieu de ${normal}`,
        "Tarif unique, quelle que soit l'offre",
        "Le montant du pack revient en totalité sur votre portefeuille",
        "Quota remis à zéro à chaque renouvellement annuel",
      ],
    },
    footnote: (quota: number, saving: string) =>
      `Sur ${quota} installations, le pack revendeur représente ${saving} d'économie. Le statut se demande à l'inscription et s'active au paiement du pack.`,
  },
  faq: {
    aria: "Questions fréquentes",
    eyebrow: "FAQ",
    title: "Questions fréquentes.",
    lead: "Ce qu'on nous demande avant de connecter un premier routeur.",
  },
  finalCta: {
    aria: "Créer un compte",
    title: "Transformez votre réseau en activité maîtrisée.",
    lead: "Commencez gratuitement. Aucun paiement à l'inscription, aucun engagement.",
    primary: "Créer mon espace SafeLinkHub",
    secondary: "Demander une démo",
  },
  footer: {
    tagline: "Le réseau commence ici.",
    subtitle:
      "Créez votre compte en deux minutes et connectez votre premier routeur aujourd'hui.",
    emailLabel: "Adresse e-mail",
    emailPlaceholder: "vous@votre-reseau.ci",
    submit: "Créer un compte",
    address: "Plateforme d'automatisation Hotspot et FAI, née à Abidjan.",
    columns: {
      product: "Produit",
      company: "Entreprise",
      resources: "Ressources",
    },
    links: {
      services: "Services",
      vpn: "VPN et accès distant",
      training: "Formations",
      home: "Accueil",
      features: "Fonctionnalités",
      platform: "Plateforme",
      pricing: "Tarifs",
      faq: "FAQ",
      shop: "Boutique",
      getStarted: "Commencer",
      contact: "Contact",
      careers: "Carrières",
      blog: "Blog",
      terms: "Conditions d'utilisation",
      privacy: "Politique de confidentialité",
      cookies: "Politique cookies",
      cookieSettings: "Gérer les cookies",
      support: "Support",
    },
    rights: (year: number) => `© ${year} SafeLinkHub. Tous droits réservés.`,
    socials: "Réseaux sociaux",
    legal: "Informations légales",
  },
  /* Contenu éditorial. La STRUCTURE (icône, largeur de colonne) reste dans
     content.ts ; seul le texte vit ici, dans le même ordre. Un test vérifie que
     les longueurs concordent — un décalage d'un cran associerait la mauvaise
     icône au mauvais titre, sans rien casser visiblement. */
  content: {
    painPoints: [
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
    ],
    quickFeatures: [
      {
        title: "Facturation hotspot intelligente",
        description: "Vendez des forfaits à la durée ou aux données, acceptez le mobile money, et voyez vos revenus arriver sur votre tableau de bord en temps réel.",
      },
      {
        title: "Surveillance réseau en temps réel",
        description: "Suivez le temps de fonctionnement, les utilisateurs actifs, la charge CPU et mémoire de chaque routeur, instantanément.",
      },
      {
        title: "Intégration en un clic",
        description: "Connectez n'importe quel routeur MikroTik RouterOS avec un seul script d'installation.",
      },
      {
        title: "Gestion depuis le cloud",
        description: "Gérez tous vos sites et routeurs depuis un seul tableau de bord central.",
      },
      {
        title: "Utilisateurs automatisés",
        description: "Provisionnez, expirez et facturez automatiquement les utilisateurs hotspot et PPPoE.",
      },
      {
        title: "Solutions FAI évolutives",
        description: "Passez d'un simple hotspot à un FAI multi-sites sans changer d'outils.",
      },
    ],
    processSteps: [
      {
        title: "Connexion instantanée",
        description: "Connectez n'importe quel routeur MikroTik en un seul script. Aucune configuration manuelle, aucun technicien sur site.",
      },
      {
        title: "Provisionnement automatique",
        description: "Vos utilisateurs hotspot et PPPoE sont créés, limités et expirés automatiquement, sans intervention manuelle.",
      },
      {
        title: "Paiement encaissé",
        description: "Mobile money ou carte bancaire : chaque forfait vendu est encaissé et inscrit dans vos ventes.",
      },
      {
        title: "Suivi en temps réel",
        description: "Uptime, charge, utilisateurs actifs : tout votre réseau, visible depuis un tableau de bord unique.",
      },
    ],
    platformFeatures: [
      {
        title: "Facturation automatisée complète",
        description: "Wave, Orange Money, MTN MoMo, Moov, Djamo ou carte bancaire : le client paie au portail et son ticket s'active tout seul.",
      },
      {
        title: "Gestion avancée PPPoE et Hotspot",
        description: "Gérez facilement les utilisateurs PPPoE avec des quotas de données, des limites de débit et des profils personnalisés.",
      },
      {
        title: "Supervision du parc en temps réel",
        description: "Disponibilité, charge et clients connectés de chaque routeur, avec une alerte dès qu'un site tombe.",
      },
      {
        title: "Système Agent et Point de Vente",
        description: "Notre fonctionnalité Agent unique permet à votre équipe de vendre des forfaits internet en espèces.",
      },
      {
        title: "Analytique et rapports détaillés",
        description: "Surveillez la santé du réseau en temps réel, suivez l'utilisation des données et analysez la croissance de vos revenus.",
      },
      {
        title: "Vouchers en quelques secondes",
        description: "Créez et imprimez des vouchers WiFi personnalisés en quelques secondes.",
      },
    ],
    hardware: [
      {
        name: "MikroTik",
        description: "Intégration RouterOS approfondie : scripts d'installation automatiques, créateur de topologie visuelle, et synchronisation des profils hotspot/PPPoE.",
      },
      {
        name: "Ruijie Reyee",
        description: "Vos bornes Reyee branchées derrière un MikroTik : leurs clients se connectent par le portail captif et paient les mêmes forfaits. Les bornes elles-mêmes ne sont pas pilotées par SafeLinkHub.",
      },
      {
        name: "TP-Link",
        description: "Vos points d'accès Omada derrière un MikroTik servent leurs clients par le même portail et les mêmes forfaits. Leur configuration reste dans Omada.",
      },
      {
        name: "Ubiquiti UniFi",
        description: "Vos points d'accès UniFi derrière un MikroTik : clients servis par le portail, forfaits et sessions suivis dans SafeLinkHub. Le contrôleur UniFi garde leur configuration.",
      },
    ],
    faqs: [
      {
        q: "Qu'est-ce que SafeLinkHub et à qui s'adresse-t-il ?",
        a: "SafeLinkHub est une plateforme de gestion FAI et de facturation hotspot conçue pour les opérateurs réseau, les propriétaires de hotspots et les FAI de toute taille.",
      },
      {
        q: "Comment fonctionne le système de facturation de SafeLinkHub ?",
        a: "Vous fixez vos forfaits et vos prix. Le client paie sur le portail Wi-Fi par mobile money, Djamo ou carte bancaire, son ticket s'active, puis il se coupe à l'heure prévue. Les ventes en espèces de vos agents s'ajoutent au même tableau.",
      },
      {
        q: "Puis-je intégrer SafeLinkHub à mon réseau existant ?",
        a: "Oui, dès que votre réseau passe par un routeur MikroTik : SafeLinkHub le pilote directement (hotspot, PPPoE, tickets, accès distant). Vos points d'accès et switches d'autres marques (Ruijie, TP-Link, Ubiquiti, Cambium…) restent en place derrière lui et profitent du même portail, des mêmes forfaits et de la même supervision. Le pilotage direct des routeurs d'autres marques n'est pas encore disponible.",
      },
      {
        q: "Qu'est-ce qui est inclus dans le plan gratuit ?",
        a: "Le compte est gratuit, sans paiement à l'inscription : forfaits, tickets, portail de paiement et suivi des routeurs. L'installation automatique et l'accès distant sont payants, avec un premier routeur installé gratuitement et une période d'accès distant offerte.",
      },
      {
        q: "Qu'est-ce que le Safecoin ?",
        a: "Safecoin (SC) est le crédit interne de SafeLinkHub : 1 SC vaut actuellement 100 XOF. Vous rechargez votre solde une fois, puis il sert à activer vos accès VPN et vos Auto-Setup. Les quotas offerts et promotions ne débitent pas de Safecoin.",
      },
      {
        q: "Comment fonctionne la surveillance réseau ?",
        a: "SafeLinkHub relève régulièrement chaque routeur : disponibilité, clients connectés, processeur et mémoire. Quand un routeur tombe hors ligne, vous recevez un e-mail ; le SMS et WhatsApp s'activent dans les réglages.",
      },
      {
        q: "Mes données réseau sont-elles sécurisées ?",
        a: "Tous les accès distants passent par un tunnel de gestion chiffré, et vos données sont isolées par organisation. Chaque membre de votre équipe a son rôle, limité aux sites que vous choisissez.",
      },
      {
        q: "Un client a perdu son ticket, que faire ?",
        a: "Il touche le visage de Noura sur la page de connexion du Wi-Fi. Elle retrouve le ticket déjà utilisé sur son téléphone et dit s'il est encore valable. Sinon, elle vous transmet la demande. Elle ne donne jamais internet sans code.",
      },
      {
        q: "Comment retirer l'argent de mes ventes ?",
        a: "Depuis « Mes gains », dans la console : vous choisissez le montant et le compte de réception, les frais s'affichent, puis la demande est vérifiée avant l'envoi. Vous suivez chaque étape jusqu'à l'arrivée de l'argent.",
      },
    ],
  },
  pricing: {
    periods: { monthly: "1 mois", quarterly: "3 mois", semiannual: "6 mois", yearly: "12 mois" },
    services: {
      mikhmon: "MikHmon (vouchers)",
      webfig: "WebFig (navigateur)",
      winbox: "WinBox",
      ssh: "SSH / SFTP",
    },
    aria: "Tarifs",
    eyebrow: "Tarifs",
    title: "Des tarifs clairs, sans surprise.",
    marker: "clairs",
    lead: "Chiffres réels, importés de la configuration de facturation — pas d'astérisque, pas de « à partir de » masqué.",
    remote: {
      title: "Accès distant sécurisé",
      sub: "Tunnel chiffré vers votre MikroTik, par service et par durée.",
      note: (rate: string) =>
        `Même tarif pour chaque service. Conversion affichée au taux 1 SC = ${rate} XOF.`,
    },
    autoSetup: {
      title: "Installation auto-setup",
      sub: "Configuration complète du routeur en un clic.",
      mobileMoneyLabel: "Hotspot avec Mobile Money",
      mobileMoneySub: "Vos clients paient sur le portail",
      hotspotLabel: "Hotspot simple",
      hotspotSub: "Vos clients entrent un ticket",
      note: "Frais unique · liage et tunnel gratuits.",
    },
    trial: {
      eyebrow: "Offert au démarrage",
      headline: (days: number) => `${days} jours d'accès distant gratuits`,
      perks: [
        "WinBox, WebFig, SSH/SFTP & MikHmon inclus",
        "Vouchers WiFi illimités",
        "Aucun paiement à l'inscription",
      ],
      cta: "Commencer gratuitement",
    },
  },
  safecoin: {
    aria: "Safecoin",
    eyebrow: "Safecoin",
    title: "Le réseau avance avec Safecoin.",
    marker: "Safecoin",
    lead: "Un crédit prépayé unique : vous rechargez une fois, puis vous activez accès distant et auto-setup sans repasser par un paiement.",
    card: {
      badge: "SFC / crédit opérateur",
      tagline: "La monnaie interne de votre réseau.",
      rateLabel: "Taux de référence",
      rateNote: "Un solde prépayé, lisible et maîtrisé pour activer vos services sans jongler entre plusieurs paiements.",
    },
    flow: {
      eyebrow: "Le circuit en trois gestes",
      title: "Rechargez une fois. Gardez la main sur chaque dépense.",
      steps: [
        { number: "01", title: "Recharge", text: "Ajoutez des XOF par votre passerelle de paiement." },
        { number: "02", title: "Crédit", text: "Votre compte reçoit automatiquement ses SC." },
        { number: "03", title: "Activation", text: "VPN et Auto-Setup débitent le bon montant." },
      ],
      perks: [
        "Historique de chaque mouvement",
        "Frais visibles avant activation",
        "Promos gratuites hors débit",
      ],
    },
    usage: {
      title: "Repères de consommation",
      sub: "Accès distant · par service et par période",
      badge: "base actuelle",
      note: "Tarif de base par service. Les frais Safecoin configurés par l’administrateur sont affichés avant chaque débit.",
    },
    setup: {
      eyebrow: "Auto-Setup",
      title: "Un budget clair pour chaque installation.",
      simple: "Hotspot simple",
      mobileMoney: "Avec Mobile Money",
      cta: "Ouvrir mon compte Safecoin",
    },
    disclaimer: "Safecoin est un crédit interne de SafeLinkHub, pas une cryptomonnaie. Le taux et les frais sont pilotés depuis la station de contrôle ; les quotas offerts, parrainages et récompenses restent gratuits.",
  },
  testimonials: {
    aria: "Témoignages",
    eyebrow: "Témoignages",
    title: "Ce que disent nos utilisateurs.",
    marker: "utilisateurs",
    lead: "Des avis réels, soumis depuis cette page et publiés après validation.",
    ratingLabel: (n: number) => `${n} sur 5`,
    fallbackRole: "Utilisateur SafeLinkHub",
    empty: {
      title: "Soyez le premier à partager votre expérience.",
      text: "Vous utilisez SafeLinkHub ? Racontez-nous — votre témoignage apparaîtra ici après validation.",
    },
    form: {
      title: "Partagez votre témoignage",
      lead: "Vous utilisez SafeLinkHub ? Dites-nous ce que vous en pensez.",
      name: "Nom *",
      role: "Rôle",
      rolePlaceholder: "Opérateur FAI, gérant de hotspot…",
      company: "Entreprise",
      rating: "Note",
      // Tableau et non fonction : ce bloc traverse la frontière serveur/client
      // (TestimonialForm est "use client"), qui refuse les fonctions.
      starLabels: ["1 étoile", "2 étoiles", "3 étoiles", "4 étoiles", "5 étoiles"],
      quote: "Votre témoignage *",
      submit: "Envoyer mon témoignage",
      sending: "Envoi…",
      thanksTitle: "Merci !",
      thanksText: "Votre témoignage a bien été envoyé. Il apparaîtra ici après validation.",
    },
  },
  blogTeaser: {
    aria: "Derniers articles",
    eyebrow: "Le blog",
    title: "Ce que nos opérateurs apprennent sur le terrain.",
    marker: "sur le terrain",
    all: "Tous les articles",
  },
  blog: {
    journal: "Journal SafeLinkHub",
    title: "Le blog",
    titleMark: "techno",
    lead: "Guides MikroTik, mobile money, automatisation FAI et coulisses produit — pour gérer et monétiser votre réseau Wi-Fi.",
    searchPlaceholder: "rechercher un article, un sujet…",
    searchLabel: "Rechercher dans le blog",
    clearSearch: "Effacer la recherche",
    articleOne: "article",
    articleMany: "articles",
    topicOne: "sujet",
    topicMany: "sujets",
    topics: "Sujets",
    allTopics: "Tous",
    noMatches: "Aucun article ne correspond à ce filtre.",
    noPosts: "Aucun article pour le moment.",
    tryAgain: "Essayez un autre sujet ou effacez la recherche.",
    checkBack: "Revenez bientôt — les premiers articles arrivent.",
    advertising: "Publicité",
    readArticle: "Lire l'article",
    allArticles: "Tous les articles",
  },
  contact: {
    cards: {
      addressLabel: "Notre bureau",
      addressValue: "Rue Nicolas Amenin, 330 — Attécoubé, Abidjan",
      phoneLabel: "Téléphone",
      phoneValue: "+225 05 05 59 20 52",
      delayLabel: "Délai de réponse",
      delayValue: "Sous 24 h ouvrées, du lundi au samedi",
      supportLabel: "Déjà client ?",
      supportValue: "Passez par le Support de votre tableau de bord",
    },
    eyebrow: "Entreprise",
    title: "Contactez-nous",
    lead: "Une question sur le produit, un partenariat ou un déploiement à grande échelle ? Écrivez-nous, nous répondons rapidement.",
    customerTitle: "Déjà client ?",
    customerText: "Pour toute question liée à votre compte ou à vos routeurs, passez par l'onglet Support de votre tableau de bord : votre demande sera rattachée à votre organisation.",
    openSupport: "Ouvrir le support",
    responseTitle: "Délai de réponse",
    responseText: "Nous traitons les messages du lundi au samedi. Comptez en général moins de 24 heures ouvrées pour une première réponse.",
    form: {
      success: "Message envoyé — merci, nous revenons vers vous rapidement.",
      name: "Nom",
      namePlaceholder: "Votre nom",
      email: "Email",
      emailPlaceholder: "vous@exemple.com",
      subject: "Sujet",
      optional: "optionnel",
      subjectPlaceholder: "Ex : Déploiement multi-sites",
      message: "Message",
      messagePlaceholder: "Décrivez votre besoin…",
      sending: "Envoi…",
      submit: "Envoyer le message",
    },
    map: {
      findUs: "Nous trouver",
      directions: "Itinéraire",
      title: "Carte",
      show: "Afficher la carte",
      privacy: "La carte est chargée depuis OpenStreetMap. Rien n'est envoyé tant que vous ne l'ouvrez pas.",
    },
  },
  boutique: {
    title: "Site en construction",
    lead: "Notre boutique d'équipement (routeurs MikroTik, antennes, switchs PoE et accessoires) arrive très bientôt, avec son propre espace dédié. Revenez la découvrir prochainement.",
    backHome: "Retour à l'accueil",
    countdown: "Retour à l'accueil dans",
    secondOne: "seconde",
    secondMany: "secondes",
    redirecting: "Redirection en cours…",
    footer: "SafeLinkHub · Boutique",
  },
  servicesPage: {
    eyebrow: "Services",
    heading: "Tout ce que SafeLinkHub fait tourner à votre place.",
    lead: "Provisionnement des routeurs, portail captif, encaissement mobile money, supervision du parc et matériel compatible : le détail de chaque brique, réuni au même endroit.",
    metaTitle: "Services | SafeLinkHub",
    metaDescription: "Provisionnement MikroTik, portail captif, mobile money, supervision : le détail des services SafeLinkHub.",
  },
  vpnPage: {
    eyebrow: "Accès distant",
    heading: "Vos MikroTik, joignables de partout.",
    lead: "Un tunnel chiffré vers chaque routeur : WinBox, WebFig, SSH et MikHmon, sans IP publique et même derrière un CGNAT. Les tarifs ci-dessous sortent de la configuration de facturation, sans astérisque.",
    metaTitle: "VPN et accès distant | SafeLinkHub",
    metaDescription: "Tunnel chiffré vers vos MikroTik : WinBox, WebFig, SSH et MikHmon, même derrière un CGNAT. Tarifs réels.",
  },
  trainingPage: {
    eyebrow: "Formations",
    heading: "Apprendre à faire tourner un réseau qui rapporte.",
    lead: "Des parcours suivis pas à pas pour installer, sécuriser et monétiser un hotspot MikroTik — et les articles du terrain pour approfondir.",
    searchLabel: "Chercher un guide",
    searchPlaceholder: "Portail captif, mobile money, MikroTik…",
    searchButton: "Chercher",
    heroCta: "Parcourir les guides",
    heroSecondary: "Voir les services",
    benefitsTitle: "Pourquoi ces contenus",
    benefits: [
      {
        title: "Écrit depuis le terrain",
        text: "Chaque guide vient d'un déploiement réel : les réglages qui ont marché, et ceux qui ont échoué.",
      },
      {
        title: "Du MikroTik concret",
        text: "Des commandes RouterOS à recopier, pas de la théorie. Vous suivez, vous appliquez.",
      },
      {
        title: "Lisible sur téléphone",
        text: "Autant de terrain que de bureau : les guides se lisent debout, à côté de la baie.",
      },
      {
        title: "En accès libre",
        text: "Aucun compte, aucun paiement. Les contenus sont ouverts, et le resteront.",
      },
    ],
    aboutEyebrow: "Qui écrit",
    aboutTitle: "Des guides écrits par ceux qui exploitent le réseau.",
    aboutText: "SafeLinkHub n'est pas une école : c'est la plateforme qui fait tourner des hotspots MikroTik en Côte d'Ivoire et ailleurs. Les guides sortent de ces déploiements — des configurations qui tournent en production, pas des exercices.",
    aboutPoints: [
      {
        title: "Vérifié sur du vrai matériel",
        text: "hAP ax, RB4011, RB5009, Chateau Pro : les réglages publiés ont été appliqués sur ces cartes.",
      },
      {
        title: "Corrigé quand le terrain contredit",
        text: "Un guide qui vieillit mal est repris. RouterOS bouge, les opérateurs mobile money aussi.",
      },
    ],
    aboutCta: "Découvrir la plateforme",
    categoriesTitle: "Explorer par thème",
    categoriesLead: "Les sujets couverts aujourd'hui, et le nombre de guides pour chacun.",
    categoryCount: (n: number) => `${n} guide${n > 1 ? "s" : ""}`,
    ctaTitle: "Prêt à monter votre premier hotspot ?",
    ctaText: "Créez votre compte : trente jours d'accès distant sont offerts, sans rien payer.",
    ctaButton: "Commencer gratuitement",
    coursesTitle: "Parcours",
    coursesEmpty: "Les premiers parcours arrivent. En attendant, les articles ci-dessous couvrent l'essentiel.",
    lessonsCount: (n: number) => `${n} leçon${n > 1 ? "s" : ""}`,
    articlesTitle: "Articles et guides",
    articlesLead: "Publiés au fil du terrain, en accès libre.",
    allArticles: "Tous les articles",
    startCourse: "Commencer le parcours",
    readArticle: "Lire l’article complet",
    backToTraining: "← Toutes les formations",
    metaTitle: "Formations | SafeLinkHub",
    metaDescription: "Parcours et guides pour installer, sécuriser et monétiser un hotspot Wi-Fi MikroTik.",
  },
  searchPage: {
    eyebrow: "Recherche",
    heading: "Chercher sur SafeLinkHub",
    placeholder: "Un routeur, un réglage, une question…",
    submit: "Rechercher",
    resultsFor: (n: number, q: string) =>
      `${n} résultat${n > 1 ? "s" : ""} pour « ${q} »`,
    empty: (q: string) => `Rien ne correspond à « ${q} ».`,
    hint: "Essayez un mot plus court, ou parcourez les formations et les services.",
    prompt: "Tapez ce que vous cherchez : une page, un guide, un parcours.",
    kinds: { page: "Page", article: "Article", course: "Formation" },
    metaTitle: "Recherche | SafeLinkHub",
    metaDescription: "Chercher une page, un guide ou une formation sur SafeLinkHub.",
  },
  servicePages: {
    hotspot: {
      eyebrow: "Service",
      heading: "Hotspot Wi-Fi",
      lead: "Le portail captif, les tickets et l'encaissement, sur vos propres MikroTik.",
      points: [
        {
          title: "Portail captif à votre marque",
          text: "Vos couleurs, votre logo, vos forfaits. Le client se connecte, choisit, paie et repart connecté sans qu'un agent intervienne.",
        },
        {
          title: "Tickets et comptes nominatifs",
          text: "Génération en lot, impression, revente par vos agents, et comptes durables pour les abonnés réguliers.",
        },
        {
          title: "Encaissement mobile money",
          text: "Orange Money, MTN MoMo, Wave et Moov Money. Le paiement crée le ticket et l'envoie par SMS, sans manipulation.",
        },
        {
          title: "Supervision du parc",
          text: "Routeurs en ligne, sessions en cours, ventes du jour : l'état réel de chaque zone au même endroit.",
        },
      ],
      cta: "Ouvrir un compte",
    },
    camera: {
      eyebrow: "Service",
      heading: "Caméra de surveillance",
      lead: "Nous installons votre vidéosurveillance sur le réseau que vous exploitez déjà.",
      // La console n'affiche ni ne pilote les caméras : le dire, sans promettre.
      soon: "Décrivez-nous le lieu, le nombre de caméras et le câblage déjà en place : nous revenons vers vous avec un montage et un devis.",
      cta: "Demander une installation",
    },
    firewall: {
      eyebrow: "Service",
      heading: "FireWall",
      lead: "Filtrage, segmentation et protection du réseau.",
      soon: "Cette offre est en préparation. Vos MikroTik appliquent déjà des règles de pare-feu posées par l'auto-configuration ; une offre de sécurité gérée, avec règles sur mesure et suivi, reste à construire. Dites-nous ce que vous devez protéger.",
      cta: "Décrire mon besoin",
    },
  },
  backToTop: "Retour en haut",
} as const;

/* `as const` fige les chaînes en types littéraux : `en` typé `typeof fr`
 * exigerait les MÊMES mots, ce qui n'a aucun sens. On élargit donc les
 * littéraux en `string` tout en gardant la structure — clés, tableaux et
 * signatures de fonctions restent vérifiés.
 *
 * Effet recherché : une clé oubliée, mal orthographiée ou dont la signature
 * change devient une erreur de compilation, jamais un mot français resté en
 * production. */
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends readonly (infer U)[]
      ? readonly Widen<U>[]
      : T extends (...args: infer A) => infer R
        ? (...args: A) => R
        : { -readonly [K in keyof T]: Widen<T[K]> };

export type Dictionary = Widen<typeof fr>;
