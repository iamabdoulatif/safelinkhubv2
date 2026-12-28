# Noura : inventaire du dépannage, écarts avec le cahier et architecture cible

Audit fait le 28/12/2026 sur `e7c3bb2b`. Phase 1 : connaissances de Noura, sans nouvelle dépendance ni migration.
Ce dépôt est public : aucun client, routeur, tarif client ni secret ici.

## 1. Ce qui a été trouvé

- Noura savait déjà bien dépanner la liaison, le portail, les tickets, MikHmon et le Wi-Fi. Elle ne savait presque rien du reste : compte, équipe, retraits, quotas, filtrage, roaming, sites.
- **Elle envoyait vers un bouton disparu.** L'en-tête de la fiche d'un routeur n'a plus de bouton « Maintenance » : ces gestes sont dans l'onglet Santé, tout en bas, à « Entretien ». Corrigé dans ses consignes, dans le constat du bilan et dans la carte d'accès MikHmon.
- Elle présentait `/admin/users` comme la page des clients Wi-Fi ; c'est l'annuaire des personnes qui ont un accès au compte. Corrigé.
- Dix pages de l'espace client lui étaient inconnues, dont le portail captif, les passerelles et le profil. Ajoutées, avec la page « mot de passe oublié ».

## 2. Inventaire des fonctions et des questions

Statut : **C** couvert, **P** partiel, **A** absent. « Avant » : au commit audité. « Après » : cette phase.
Preuve : l'écran ou le module qui porte la fonction, et la section de `src/lib/ai/depannage.ts` qui répond.

### Routeurs et installation

| Fonction | Questions attendues | Avant | Après | Preuve |
|---|---|---|---|---|
| État du parc | « Mon routeur est hors ligne », « il est bloqué », « données figées » | C | C | outil `etat_routeurs` ; section Liaison |
| Coupures | « Mon réseau coupe coupe », « le courant saute » | P | C | sujets `interfaces`, `journal` ; Liaison |
| Sortie internet | « Connecté mais pas d'internet », pas de NAT, pas de route | A | C | `router-audit.ts` (`no-default-route`, `no-nat`) ; Liaison |
| Conflit d'adresses | « Depuis la nouvelle box, plus rien ne marche » | A | C | `router-audit.ts` (`ip-overlap`) ; Liaison |
| Ajout d'un MikroTik | « resolving error », device-mode, installation au téléphone | C | C | `settings/router-setup` ; Installation |
| Auto-setup | « J'ai payé et rien ne se lance », « ça s'est arrêté » | A | C | `AutoSetupInstallStep.tsx`, `lib/billing` ; Installation |
| Branchement | « Où je mets le switch ? » | A | C | guide de raccordement ; Installation |
| RouterOS 6 | « Le tunnel ne monte pas » | P | C | `RemoteAccessTabs.tsx` (port 443) ; Liaison |
| Verrouillage | « Tous les ports sont éteints » | P (mauvais endroit) | C | `RouterRowActions.tsx` ; Liaison |
| Mise à jour, firmware | « Comment mettre à jour ? » | P (mauvais bouton) | C | `MaintenancePanel.tsx` ; Mises à jour |
| Rétrograder, réinitialiser, retirer | « Je veux tout effacer », « enlever ce routeur » | A | C | `MaintenancePanel.tsx`, zone sensible ; Mises à jour |
| Sauvegarde, remplacement | « Mon routeur est mort, comment récupérer mes tickets ? » | P | C | `router/backups` ; Mises à jour |
| Accès à distance | « Le lien WinBox ne s'ouvre pas », « j'ai payé, c'est fermé » | P | C | `remote-access`, `open-forward.ts` ; Accès à distance |

### Portail, tickets et forfaits

| Fonction | Questions attendues | Avant | Après | Preuve |
|---|---|---|---|---|
| Affichage du portail | « La page ne vient pas », certificat, logos absents | C | C | correctifs `hotspot-relance`, `portal-tls`, `walled-garden` ; Portail captif |
| Point d'accès externe | « Ça marche par câble, pas sur l'antenne » | A | C | `router-audit.ts` (`foreign-ap-portal`) ; Portail captif |
| Modèle, logo, contacts | « Changer mon logo », « ajouter un vendeur », prix non mis à jour | P | C | `settings/captive-templates` ; Portail captif |
| Code refusé, un seul appareil | « Le code ne passe pas », « marche sur un seul téléphone » | C | C | `diagnostic_ticket`, `tickets-mac` ; Tickets |
| Dates d'expiration | « Mes tickets ne finissent jamais » | C | C | `ticket-expiry`, `expiry-sweep` ; Tickets |
| **Réparer l'expiration et les ventes** | « Les tickets de cent francs ne coupent plus », « ce forfait n'apparaît pas dans les ventes » | A | C | `MaintenancePanel.tsx`, `accounting-repair-actions.ts`, constat `onlogin-refused` ; Tickets |
| **Réparer l'affichage des ventes** | « Le rapport MikHmon est vide » | P | C | `MaintenancePanel.tsx`, `startSalesReportRepair` ; MikHmon |
| Création, impression, import, corbeille | « Mon fichier est refusé », « j'ai archivé par erreur » | A | C | `vouchers/actions.ts` ; Tickets |
| Forfaits | « Mets deux mégas », « changer le prix », « deux téléphones par code » | P | C | `packages/actions.ts` : prix, volume, appareils modifiables, débit non ; Tickets |
| Roaming | « Le code marche ici mais pas là-bas », « il a changé de téléphone » | A | C | `admin/roaming` ; Tickets |
| Agents | « Le code vendu par mon agent est refusé » | A | C (contournement) | `agents/actions.ts`, voir section 6 ; Tickets |

### Wi-Fi, débit et consommation

| Fonction | Questions attendues | Avant | Après | Preuve |
|---|---|---|---|---|
| Débit | « Ça rame trop » | C | C | `throughput`, `cap` ; Wi-Fi et débit |
| Port lent | « J'ai la fibre mais 90 Mbit/s » | A | C | `router-audit.ts` (`eth-100m`) ; Consommation |
| Wi-Fi 5 GHz | « Je ne vois pas le 5 GHz » | C | C | `wifi-dfs` ; Wi-Fi et débit |
| Quota | « Le Starlink est fini ? », « lien bridé » | A | C | `UsagePanel.tsx`, `quota-guard.ts` ; Consommation |
| Débit par client | « Deux mégas pour chaque client » | A | C | `UsagePanel.tsx` ; Consommation |
| Historique | « Que s'est-il passé hier soir ? » | A | C | `TrafficHistoryPanel.tsx` ; Consommation |
| Filtrage | « Bloquer des sites », « un bon site est bloqué » | A | C | `ContentFilterPanel.tsx` ; Consommation |
| Chaleur | « Le MikroTik chauffe trop » | A | P : conseils, pas de mesure | aucune lecture de température dans `router-observe.ts` ; Consommation |
| Deux connexions | « Une ligne est tombée » | P | P | `DualWanPanel.tsx` ; Wi-Fi et débit |
| Discrétion côté fournisseur | « Le fournisseur voit-il mon routeur ? » | A | P : seulement « le volume ne se cache pas » | `WanStealthPanel.tsx` ; Consommation |
| PPPoE | « Mes clients filaires ne se connectent pas » | A | A | `ServicesWizard.tsx` ; phase 4 |

### Argent, compte et équipe

| Fonction | Questions attendues | Avant | Après | Preuve |
|---|---|---|---|---|
| Paiement d'un client | « Il a payé, pas de code » | C | C | `ventes_portail` ; Paiement |
| Passerelles | « Aucun paiement ne passe » | P | C | `settings/payment-gateways` ; Paiement |
| Revenus | « Fais-moi sortir la recette d'hier » | C | C | outil `revenus_zones` |
| Écart de totaux | « MikHmon et le site ne disent pas pareil » | A | C | `zone-revenue.ts` ; MikHmon |
| Retraits | « Où est mon argent ? », retrait refusé | A | C | `payout-actions.ts` ; Compte |
| Portefeuille, caisse, dépenses | « Recharge en attente », « ce solde est faux » | A | C | `admin/billing`, `admin/float` ; Compte |
| Vérification d'identité | « On me demande ma pièce » | A | C | `lib/kyc/gate.ts` ; Compte |
| Connexion | Mot de passe oublié, code refusé, activation | A | C | `app/auth`, `admin/profile` ; Compte |
| Équipe et rôles | « Mon employé ne voit pas les routeurs », invitation | A | C | `auth/roles.ts`, `admin/members` ; Compte |
| Sites, transferts | « Ranger par agence », « j'ai vendu mon routeur » | A | C | `admin/sites`, `admin/router-transfers` ; Compte |
| Alertes et SMS | « Je ne reçois rien » | P | C | `lib/notifications`, `lib/sms` ; Compte |
| Menu et langue | « Une page a disparu » | A | C | `AdminSidebar.tsx` ; Compte |
| MikHmon en ligne | « Le tableau est désactivé », « changer l'adresse » | P | P | `admin/mikhmon-online` ; Installation |
| Auto-Pilot, partage de charge payant | « Le code de liaison a expiré » | A | P : page citée | `settings/autopilot` |

Les écrans réservés à l'équipe SafeLinkHub (autorisations, retraits à approuver, contenu du site) sont hors inventaire : ils ne servent pas au dépannage des utilisateurs.

## 3. Comparaison avec le cahier

| § | Sujet | État | Constat |
|---|---|---|---|
| 1 | Mission | Fait en partie | Noura comprend, voit, écoute, parle, diagnostique, fait appliquer après accord et vérifie |
| 2 | Mistral au centre | Partiel | Un modèle par usage, réglable par variable ; pas de choix selon la difficulté. Appels isolés dans `src/lib/ai/` |
| 3 | LangChain | Absent | Non recommandé : voir section 4 |
| 4 | LangGraph | Absent | Boucle bornée en tours et en temps ; pas de reprise après coupure |
| 5 | RAG | Absent | Base de dépannage écrite à la main, recherche dans le site, recherche internet avec sources |
| 6 | Vision | Partiel | Photos, captures, PDF et documents : oui. Partage d'écran : non. La caméra ne sert qu'aux gestes, l'image reste sur l'appareil |
| 7 | Voix | Partiel | Mains libres, fin de parole, réduction de bruit, écho, interruption (sauf iPhone et iPad). Transcription progressive : non |
| 8 | Plusieurs sens à la fois | Partiel | Parole, photo, page ouverte et lectures en direct se combinent ; pas de vidéo |
| 9 | Mémoire | Partiel | Échanges, apprentissages et incidents ; effaçable. Pas de reprise d'une intervention |
| 10 | Compétences modulaires | Absent | Les fonctions existent, sans registre ni interrupteur |
| 11 | Outils structurés | Partiel | 18 fonctions, droits vérifiés au serveur. Manquent plan de réparation, retour arrière et rapport |
| 12 | MCP | Absent | Aucun besoin actuel |
| 13 | Surveillance | Partiel | Six pannes suivies. Manquent tickets, ventes, quota, sauvegardes, paiements, auto-setup |
| 14 | Niveaux d'autonomie | Absent | Un seul niveau de fait : proposer, puis demander l'accord (niveau 3) |
| 15 | Autoréparation | Partiel | Accord et vérification partout ; sauvegarde préalable et retour arrière seulement sur certaines réparations |
| 16 | Retour d'expérience | Partiel | Correctif et suite de l'incident gardés ; pas d'avis de l'utilisateur ni de validation |
| 17 | Interface | Partiel | Conversation, micro, documents, étapes, accords, page active. Manquent historique des interventions et réglages |
| 18 | AI Control Center | Absent | |
| 19 | Coûts | Partiel | Limites horaires, images réduites, lectures à la demande. Aucun comptage des jetons, pas de cache |
| 20 | Sécurité | Fait pour l'essentiel | Isolement par session, droits, secrets masqués, textes lus traités comme des données. Manque un arrêt d'urgence |
| 21 | Consigne permanente | Fait | Noura garde son nom, son visage et sa personnalité, comme décidé |
| 22 | Évaluation | Partiel | Tests du code ; aucun jeu mesuré de voix, de photos ou de diagnostics |
| 23 | Méthode | En cours | Phase 1 livrée ici |

Dépendances externes : mesures Starlink (pas d'accès officiel utilisé aujourd'hui), enregistrements vocaux autorisés pour mesurer les accents, matériel pour un agent IoT. L'ancien agent local a été retiré volontairement : à ne pas relancer sans décision.

## 4. Architecture cible

```
Noura (écran, voix, photo)
  → route serveur : session, droits, quota
    → boucle actuelle : choix du modèle, budget, comptage
      → lectures en direct, base de dépannage, recherche documentaire
      → intervention : plan → accord → sauvegarde → correctif → vérification → rapport
Surveillance (règles fixes) → incident → explication par n8n → proposition à l'écran
```

Choix proposés :

- **Garder la boucle actuelle plutôt que LangChain et LangGraph.** Elle est courte, testée, bornée. Une table d'interventions dans Postgres donne la reprise et l'historique. LangGraph ne se justifierait qu'avec de longs parcours à plusieurs branches.
- **Garder les règles fixes pour détecter, le modèle pour expliquer.** Aucun calcul d'argent par le modèle.
- **Recherche documentaire en deux temps.** D'abord la recherche plein texte de Postgres, sans rien installer ; les vecteurs (`pgvector`) seulement si la mesure montre qu'elle rate des réponses.
- **Un registre simple des compétences** : un fichier qui groupe les fonctions, leur risque et leur droit, avec un interrupteur en base.

## 5. Phases suivantes

Tarifs Mistral relevés le 28/12/2026 sur [la page officielle](https://mistral.ai/pricing/api/), en dollars. Estimations calculées, non mesurées.

| Phase | Contenu | Dépendances, base, variables | Coût d'usage | Risque |
|---|---|---|---|---|
| 2. Mesurer et payer moins | Jetons, voix et pages comptés par organisation ; cache des consignes (`prompt_cache_key`) ; quotas ; première page AI Control Center | 1 table ; aucune dépendance | Baisse attendue : l'entrée en cache coûte 10 % du prix | Faible |
| 3. Interventions suivies | Plan, accord, sauvegarde, vérification, rapport, reprise, arrêt d'urgence ; niveaux 1 à 3 | 1 ou 2 tables | Presque nul | Moyen : touche aux correctifs |
| 4. Surveillance élargie | Tickets qui ne finissent plus, ventes absentes, quota, sauvegardes, paiements, auto-setup ; fiches PPPoE et MikHmon en ligne | Tables de veille existantes | Quelques avis de plus par jour | Moyen : trop d'alertes |
| 5. Base documentaire | Import, recherche plein texte, version RouterOS, sources ; vecteurs si utile | 1 ou 2 tables ; `pgvector` changerait l'image de la base | Vecteurs : 0,10 $ par million de jetons | Moyen : droits des sources, changement de base |
| 6. Écran partagé et photo directe | Une image à la demande, arrêt visible | Aucune | Comme une photo aujourd'hui | Faible ; pas de partage d'écran sur téléphone |
| 7. Voix en temps réel | Transcription progressive | Service WebSocket à héberger | 0,008 $/min contre 0,0035 | Élevé : réseau mobile, hébergement |
| 8. Autonomie de niveau 4, rapports PDF et Excel, MCP | Seulement des gestes sans coupure, acceptés d'avance | À étudier après la phase 3 | Selon l'usage | Élevé pour l'autonomie |

Ordre conseillé : 2, 3, 4, puis mesurer avant de décider 5 à 8.

**Coût d'une question aujourd'hui.** Hypothèse : trois tours, environ 14 000 jetons d'entrée par tour, Mistral Large 4 à 0,70 $ l'entrée et 2,10 $ la sortie par million. Environ 0,03 $ par diagnostic. Les nouvelles fiches ajoutent environ 2 500 jetons par tour, soit 0,005 $ par diagnostic. Avec le cache de la phase 2, environ 0,01 $ au total si les tours y trouvent les consignes.
Un document coûte 0,004 $ la page, une minute dictée 0,0035 $, une réponse lue de 300 caractères 0,004 $.

Variables existantes, inchangées : `MISTRAL_API_KEY`, `MISTRAL_AGENT_MODEL`, `MISTRAL_MODEL`, `MISTRAL_OCR_MODEL`, `MISTRAL_WEB_MODEL`, `MISTRAL_VOICE_MODEL`. Aucune nouvelle n'est nécessaire avant la phase 5.

## 6. Problèmes vus en passant, non corrigés

- **Vente par un agent.** `sellPackageAsAgent` (`src/lib/agents/actions.ts`) enregistre le ticket et l'encaissement, mais aucun code trouvé ne crée ce ticket sur le MikroTik : le client recevrait un code refusé. Lu dans le code, non essayé sur un routeur.
- `src/lib/notifications/whatsapp-shared.ts` cite encore le chemin « Maintenance ».
- « Me montrer » ouvre la fiche d'un routeur sur sa vue d'ensemble : il faut encore toucher « Santé » avant un bouton d'Entretien.

## 7. Limites de cette phase

- Les tests vérifient que chaque page et chaque bouton d'Entretien cités existent, et que les sujets ont une fiche. Ils ne mesurent pas la qualité des réponses du modèle : aucun essai avec Mistral n'a été fait, faute de clé dans l'environnement de travail.
- Les fiches viennent de la lecture du code, pas d'un essai sur un routeur.

## Ajouter une fiche

Une ligne dans `src/lib/ai/depannage.ts` : ce que dit l'utilisateur, la cause, le geste. Une page nouvelle s'ajoute aussi à `PAGES` dans `saas-agent.ts`. Lancer `npx tsx --test src/lib/ai/saas-agent.test.ts`.
