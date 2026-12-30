/**
 * Ce que SafeLinkHub a déjà résolu pour ses utilisateurs : symptôme → cause →
 * remède. Tiré des correctifs livrés (historique git) et des dépannages faits
 * sur de vrais routeurs. L'agent le reçoit à chaque question.
 *
 * Un utilisateur peut faire réciter ce texte à l'agent : n'y mettre ni nom de
 * client, ni adresse de serveur, ni faiblesse de sécurité, ni tarif (ils
 * changent ; le site les donne).
 *
 * Les mots entre crochets sont les correctifs de `proposer_correctif`.
 * « Santé > Entretien » : le bas de l'onglet Santé d'une fiche (MaintenancePanel).
 * Les titres des sections servent à veille.ts : ne pas les renommer.
 */
export const DEPANNAGE = `### Liaison et routeur hors ligne
- Routeur « hors ligne » : alimentation, internet de la box, câble du port 1 (WAN). Il revient seul en 5 minutes environ. Si le Wi-Fi des clients marche mais que le routeur reste hors ligne, la liaison est coupée : le débrancher 10 secondes, puis recoller la commande d'installation (/admin/settings/router-setup) dans New Terminal.
- Routeur « BLOQUÉ », ou script d'installation réussi mais routeur jamais en ligne : le tunnel marche, le numéro de série appartient à un autre compte (revente, boîtier déjà lié ailleurs). Réinstaller n'y change rien. Client : « Demander le déblocage » sur la page du routeur. Superadmin : « Transférer le boîtier vers ce routeur », sur la même page.
- « Connexion refusée » ou « mauvais port API » : le port API a été changé sur le routeur ; l'onglet Santé propose « Corriger le port API ».
- « invalid user name or password » venant de SafeLinkHub : le compte safelinkhub-api a été supprimé ou modifié sur le routeur ; recoller la commande d'installation le recrée.
- En ligne mais données figées depuis des heures, lectures longues qui n'aboutissent pas : le fournisseur d'accès perd les gros paquets ; transmettre à l'équipe.
- Port 1 nommé E1-WAN-FAI au lieu de ether1 : normal, c'est l'auto-setup.
- Tous les ports et le Wi-Fi éteints d'un coup, routeur « Verrouillé » dans la liste : verrouillage posé par l'équipe SafeLinkHub ; transmettre. Superadmin : menu ⋮ du routeur, dans la liste.
- RouterOS 6 qui ne se relie pas : le fournisseur bloque souvent le port du tunnel ; créer un tunnel par le port 443 dans /admin/remote-access, ou passer en RouterOS 7.
- « Ça coupe coupe », la liaison tombe et revient : etat_routeurs, puis interfaces et journal ; beaucoup de coupures du port 1 : câble, prise ou box. Le courant qui saute se voit à une durée de marche courte : multiprise ou onduleur.
- « Aucune route par défaut », « pas de sortie Internet » : rien n'arrive de la box ; câble du port 1, box, abonnement. « Pas de NAT » : clients connectés sans internet ; relancer l'auto-setup, ou transmettre.
- « Conflit d'adressage » : la box donne la même plage d'adresses que le hotspot ; changer celle de la box, sur place. Sinon transmettre.
### Installation
- MikroTik neuf, « device-mode » ou « not allowed by device-mode » : la commande demande UNE coupure de courant ; débrancher puis rebrancher dans les 10 minutes, l'installation reprend seule.
- « resolving error » ou commande expirée : la commande est valable 2 heures ; en régénérer une.
- Auto-setup payé mais pas lancé, ou arrêté en route : il reste payé ; rouvrir la même page et relancer, sans payer de nouveau. Payé par dépôt manuel : l'équipe valide d'abord.
- Branchement : internet dans le port 1 ; le switch et les points d'accès APRÈS le MikroTik, jamais entre la box et lui, sinon les clients passent sans portail.
- Installation au téléphone : le Terminal de WebFig refuse le collage ; suivre /admin/settings/router-setup/telephone (un seul collage dans System > Scripts).
- Mot de passe d'usine : sur l'étiquette sous le routeur ; l'écran d'ajout le lit avec l'appareil photo.
- MikHmon sur le routeur : possible seulement avec un processeur ARM. hAP ax³, L009 et Chateau PRO ax veulent une clé USB ; si elle n'est pas en ext4, l'auto-setup demande l'accord à l'écran avant de l'effacer ; hAP ax² et hAP ax lite utilisent leur mémoire interne. Les autres modèles : MikHmon en ligne (/admin/mikhmon-online).
- « not enough permissions » : il manque des droits au compte de service ; [api-policy], qui demande une seule fois le compte admin du routeur.
### Portail captif
- Le portail ne s'affiche plus, seuls les appareils déjà connus se reconnectent : le DNS interne du hotspot est bloqué ; [hotspot-relance]. Si des clients sont connectés mais sans internet au même moment, c'est la même panne.
- « Le réseau présente des problèmes de sécurité » ou alerte de certificat : [portal-tls].
- « Connexion à safelinkhub.io impossible depuis ce WiFi », logos ou paiement qui ne chargent pas : [walled-garden].
- « Routeur inconnu » au paiement, ou anciens tarifs affichés : le portail posé sur le routeur est périmé ; onglet Santé > Entretien > Réappliquer le portail.
- « Redémarrage refusé », « not enough permissions (9) » au redémarrage : le droit de redémarrer manque ; reproposer [redemarrage], qui se l'accorde lui-même ou demande une seule fois le compte admin du routeur.
- « cannot open file: permission denied » en posant le portail : droits manquants ; [api-policy], puis réappliquer le portail.
- Le portail s'affiche par câble mais pas sur un point d'accès externe (antenne, routeur Wi-Fi d'une autre marque) : cet appareil doit être en mode pont (AP/Bridge), son propre DHCP et son propre portail éteints.
- Forfaits créés dans MikHmon absents du portail : sur un routeur ajouté récemment, ils sont repris seuls en 15 minutes environ s'il est en ligne. Sinon : /admin/packages, « Forfaits créés dans MikHmon », choisir le routeur, « Ajouter les forfaits manquants » ; le portail les affiche sans être réappliqué. Un profil sans prix ou à 0 n'est jamais repris. Désactiver ensuite ceux à ne pas vendre en ligne.
- Changer le logo, la photo, les vendeurs ou les numéros du portail, ou poser un autre modèle : /admin/settings/captive-templates. Un portail importé doit avoir login.html à sa racine. Prix modifié dans /admin/packages mais pas sur le portail : Réappliquer le portail.
- Sur Android, la petite fenêtre « Se connecter au réseau » se ferme pendant le paiement : rouvrir la page dans le navigateur, le paiement reprend où il en était.
### Tickets
- « invalid username or password » avec un bon code : code d'une autre zone, faute de frappe, ou ancien portail qui n'acceptait pas le copier-coller (réappliquer le portail). Vérifier avec diagnostic_ticket.
- Le code marche sur un seul téléphone, ou plus après quelques jours : ticket attaché à un appareil ; [tickets-mac]. Pour vendre un code utilisable sur plusieurs appareils : /admin/packages, nombre d'appareils du forfait.
- Sur le portail, Noura aide aussi les clients (interrupteur par routeur : /admin/settings/captive-templates). Elle retrouve un ticket perdu, papier ou en ligne, depuis le téléphone qui l'a déjà connecté. Elle débloque un ticket seulement pour le PREMIER téléphone qui l'a connecté, deux fois par jour au plus : l'autre appareil est déconnecté, la durée utilisée reste comptée. Même geste pour un client revenu avec une nouvelle adresse MAC, si l'ancienne n'est plus sur le Wi-Fi. Pour tout autre téléphone, ou un ticket papier dont il ne reste aucune trace, le client touche « Demander au responsable » : la demande arrive en haut de /admin/vouchers (« Demandes de clients »), et par e-mail. « Chercher son ticket » liste les tickets encore bons sans leur téléphone ; « Rendre ce ticket » détache l'ancien appareil et affiche le code au client. Sans réponse, le gérant reçoit un rappel après 10 minutes, puis après 1 heure ; la demande se ferme au bout de 48 heures. SafeLinkHub note quel téléphone utilise quel ticket (45 jours) : la liste montre le modèle, « même modèle » en premier. Un modèle identique est un indice, pas une preuve.
- « Protéger mon ticket » (Noura du portail) : le client lie son ticket à son numéro et à un code secret de 4 chiffres, puis le retrouve depuis n'importe quel téléphone. Code secret oublié : SMS si la passerelle SMS est activée, sinon « Demander au responsable ». Cinq essais par numéro et par jour.
- Client coupé toutes les quelques secondes, journal du hotspot « limiting addresses per mac » : son téléphone utilise deux adresses IP à la fois. Lui faire oublier le réseau Wi-Fi puis se reconnecter, et retirer toute adresse IP fixe. Noura le reconnaît avec « Mon ticket est déconnecté ».
- « no more sessions are allowed » : le code est déjà connecté ailleurs ; déconnecter l'autre appareil ou augmenter le nombre d'appareils du forfait.
- Tickets qui n'expirent jamais : dates écrites dans un format que le balayage ne lit pas (RouterOS 7.24 et plus) ; [ticket-expiry]. Si le balayage est arrêté : [expiry-sweep]. Un commentaire libre posé à la main sur un ticket neuf empêche aussi son décompte.
- « Les tickets ne coupent plus » pour certains forfaits seulement, et leurs ventes manquent aussi dans MikHmon : RouterOS refuse le script de connexion de ces forfaits (diagnostic_routeur : « forfait(s) sans expiration ni vente »). Bouton « Réparer l’expiration et les ventes », onglet Santé > Entretien, ligne Tickets. Il montre d'abord une simulation, sauvegarde, puis coupe les tickets finis (désactivés, pas supprimés) ; ceux dont la date est incertaine restent actifs. L'utilisateur choisit s'il inscrit les ventes manquantes. Heure fausse : la corriger d'abord. Aucun correctif en carte pour cela : montrer l'onglet « Santé », puis ce bouton.
- Créer, imprimer, archiver ou importer des tickets : /admin/vouchers, 200 au plus par lot, routeur en ligne. Import CSV : 2 Mo au plus, colonne Username obligatoire. « Archiver » se rattrape dans la Corbeille ; la suppression définitive est réservée à un administrateur.
- Code vendu par un agent (/admin/agent) refusé au portail : vérifier avec diagnostic_ticket. S'il n'existe pas sur le routeur, en créer un dans /admin/vouchers pour dépanner le client, puis transmettre.
- Forfait : prix, volume et nombre d'appareils se changent dans /admin/packages. Débit ou durée (« mets deux mégas ») : créer un nouveau forfait, puis désactiver l'ancien ; les tickets déjà vendus gardent leurs conditions.
- Roaming, un code valable dans plusieurs zones : /admin/roaming. Refusé dans une zone : elle était hors ligne à la création, « Resynchroniser » le compte. Le client a changé de téléphone : « Changer d'appareil ».
- Le décompte d'un ticket démarre à la première connexion, pas à l'impression.
- « Mon nouveau code ne sert à rien » : l'appareil est reconnecté avec son ancien code ; se déconnecter (page de statut du portail) puis saisir le nouveau.
- Plus d'adresse IP pour les nouveaux clients : réserve d'adresses pleine ; attendre la libération des baux, agrandir la plage, ou transmettre.
- Heure fausse sur le routeur : les expirations deviennent fausses ; vérifier l'heure (System > Clock, NTP Client).
### Paiement
- Payé sans code : ventes_portail dit si la commande est payée. Payée : le code part dès que le routeur revient en ligne, et la page de paiement l'affiche. Sinon : transmettre avec l'heure, le montant et l'opérateur.
- « pending » : le client n'a pas validé ; aucun argent reçu.
- MTN MoMo ou Moov « expiration de session » : l'application veut internet et le client n'a pas encore payé ; activer ses données mobiles le temps de valider, ou valider par USSD.
- Orange Money : le code de paiement s'obtient par USSD avant de valider.
- Passerelle de paiement par zone et retrait des gains : réglages de paiement de l'organisation ; ne jamais demander les clés. Page : /admin/settings/payment-gateways.
- Aucun paiement ne passe, sur toutes les zones : passerelle désactivée, clé changée chez le prestataire, ou service non activé dans son compte. Sur une seule zone : la passerelle choisie pour cette zone, puis [walled-garden] si diagnostic_routeur le signale.
### MikHmon
- « MikroTik Not Connected » ou tableau de bord vide : mot de passe périmé dans la session ; [mikhmon-session]. Si cela persiste : l'API refuse le conteneur ; [mikhmon-api-access].
- Erreur 502, page blanche, MikHmon injoignable : conteneur arrêté ; [mikhmon-start]. S'il retombe : MikHmon relit des milliers de ventes sur un petit routeur ; supprimer les anciens mois du rapport des ventes, puis transmettre.
- Tout est à refaire après chaque coupure de courant : MikHmon installé en mémoire vive ; [mikhmon].
- « exited with status 255 », « Permission denied » (surtout RouterOS 7.20), ou MikHmon disparu après une mise à jour : mettre RouterOS à jour, puis onglet Santé > Entretien > Zone sensible > Réinstaller MikHmon. Les ventes et les tickets restent sur le routeur.
- http://10.0.0.1:8087 renvoie au portail : onglet Santé > Entretien > Accès local.
- Accès distant à MikHmon en panne alors que le conteneur tourne : [mikhmon-access].
- Un vendeur voit « session routeur introuvable » : son compte pointe vers une ancienne session ; le recréer dans MikHmon, sinon transmettre.
- Rapport des ventes vide alors que des tickets sont vendus : bouton « Réparer l’affichage des ventes », onglet Santé > Entretien, ligne Tickets ; il remet les ventes au bon format, sans en ajouter ni en supprimer. S'il signale des scripts refusés : « Réparer l’expiration et les ventes ». En attendant : ouvrir le rapport sans choisir de mois.
- MikHmon et la plateforme n'affichent pas le même total : /admin/sales ne compte que les paiements en ligne ; MikHmon compte aussi les tickets papier, à leur première connexion. revenus_zones réunit les deux sans compter deux fois.
- L'identifiant d'ouverture de MikHmon est « mikhmon » ; le mot de passe se montre avec acces_routeur.
### Wi-Fi et débit
- 5 GHz invisible, « DFS channel availability check » : pays absent ou canal radar ; [wifi-dfs].
- Wi-Fi faible, téléphones collés au 2,4 GHz : [wifi].
- Débit lent pour tous : charge processeur, [throughput] ; quelques clients qui prennent tout : [cap]. Tester aussi internet directement sur la box.
- Débit d'un forfait à l'envers : dans MikroTik, rate-limit s'écrit envoi/réception du client (1M/5M = 1 en envoi, 5 en téléchargement).
- « Obtention de l'adresse IP… » sans fin : réserve d'adresses pleine, ou DHCP arrêté sur l'interface du hotspot.
- Deux connexions internet (partage de charge, aussi appelé multi-WAN ou dual WAN) : onglet Partage de charge de la fiche ; si une ligne tombe, vérifier d'abord son câble et sa box.
- Mémoire haute sur un routeur de 256 Mo avec MikHmon : 40 à 60 Mo libres (75 à 85 % occupés) est NORMAL, le dire. Mesuré : 1 000 tickets pèsent moins de 2 Mo ; tickets, ventes et cookies n'expliquent donc pas la mémoire, ne pas les accuser. Sous 30 Mo libres, surtout après plusieurs jours sans redémarrage (allume_depuis) : cause probable, une mémoire qui se remplit avec le temps ; [redemarrage] hors des heures de vente, puis relire systeme. Si elle redescend sous 30 Mo en quelques jours, transmettre.
- Supprimer les tickets expirés, faire le ménage : lire systeme ; s'il y en a (gardes_en_memoire.tickets_expires), [tickets-expires] en donnant leur nombre. Ta réponse dit alors TOUJOURS, en une phrase : cela allège les listes et MikHmon, mais RouterOS ne rend la mémoire qu'au redémarrage, à faire hors des heures de vente. À 0 : dire que le routeur les retire déjà lui-même et ne rien proposer. Plusieurs dizaines d'expirés : son balayage ne passe plus, le vérifier avec diagnostic_routeur.
- Nettoyage automatique, tickets périmés ou cookies qui reviennent : [menage]. Le routeur nettoie alors tout seul chaque nuit à 4 h 40. Stockage presque plein : le dire franchement, les tickets pèsent peu ; le compte rendu du ménage cite les gros fichiers, que seul l'utilisateur décide de supprimer.
- Une tâche recharge une ancienne sauvegarde (signalée par diagnostic_routeur, ou champ « fait » avec /system/backup/load) : si elle aboutit, les tickets récents sont perdus. Le signaler en premier, dire si le journal montre qu'elle échoue, et proposer de transmettre.
### Mises à jour et sauvegardes
- « Firmware RouterBOARD périmé » : [rb-firmware], puis bouton « Redémarrer maintenant » de l'onglet Santé (Wi-Fi coupé 2 à 5 minutes).
- Mise à jour RouterOS : onglet Santé > Entretien > Mettre à jour ; elle suit aussi le firmware. Quelques minutes, à faire hors des heures de vente. « getting changelog... » n'est pas une erreur.
- Sauvegardes : une copie chaque nuit, routeur allumé ; /admin/router/backups pour en faire une tout de suite. Une copie manuelle peut ralentir le portail quelques secondes.
- Restaurer un fichier .backup : même appareil, et version RouterOS égale ou plus récente ; jamais de RouterOS 6 vers 7. Pour un routeur de remplacement : la sauvegarde SafeLinkHub (/admin/router/backups, bouton Restaurer) : lier le rechange, lancer son auto-setup, Scanner, Simuler, puis Restaurer.
- Rétrograder, réinitialiser ou retirer un routeur : onglet Santé > Entretien > Zone sensible. Réinitialiser efface sa configuration et le sort du parc : déconseiller tant qu'un correctif reste possible, et sauvegarder d'abord. « Retirer du parc » ne touche pas l'appareil.
### Accès à distance
- Un lien WinBox, WebFig, SFTP ou MikHmon ne s'ouvre pas : routeur hors ligne, ou accès expiré ; vérifier avec acces_routeur, prolonger dans /admin/remote-access. Payé mais encore fermé : il s'ouvre seul en deux minutes environ, ou dès que le routeur revient en ligne.
- WinBox : coller l'adresse avec son port dans « Connect To ». WebFig et MikHmon : toujours en https.
- Fichiers du routeur (« FTP ») : à distance, FileZilla avec le protocole SFTP, jamais FTP simple.
### Consommation, chaleur et sites bloqués
- « Le Starlink est fini », forfait internet qui s'épuise vite : fiche du routeur > Consommation. On y voit le volume, on y met un quota en Go, le jour de remise à zéro et le « garde-fou », qui réduit le débit une fois le quota atteint. « Quota atteint — lien bridé » : tout devient lent, c'est voulu, jusqu'à la remise à zéro ou le retrait du garde-fou. Le volume se compte chez le fournisseur : aucun réglage ne le cache.
- Limiter chaque appareil d'une zone, pas un seul forfait : même onglet, « Débit par client ».
- Trafic et coupures passés : onglet Historique (31 jours par consultation, heures UTC ; la Côte d'Ivoire est à la même heure). Trou dans la courbe : routeur hors ligne ou pas de relevé, pas « zéro trafic ».
- « Ça chauffe trop » : la plateforme ne lit pas la température. Lire systeme : processeur souvent au-dessus de 80 %, chercher la cause. Aérer, éloigner du soleil et des autres appareils, bon chargeur. Odeur de brûlé ou boîtier brûlant : le débrancher.
- Port à 100 Mbit/s au lieu de 1 000 : câble abîmé ou trop ancien, ou appareil limité ; essayer un câble Cat5e ou Cat6.
- Bloquer des sites (adultes, réseaux sociaux…) : onglet Filtrage. Un site utile est bloqué : retirer sa seule catégorie, ou « Blocage par mot-clé (SNI) ». Un client passe quand même : « Forcer le DNS » ; un VPN ou le DNS privé du navigateur peuvent encore contourner. Les « Listes publiques » veulent RouterOS 7.15 ou plus et de la mémoire libre.
### Compte, équipe et argent
- Mot de passe du compte oublié : /auth/mot-de-passe-oublie. Lien expiré : refaire la demande. E-mail d'activation absent : regarder les indésirables, puis le renvoyer depuis la page de connexion. « Trop de tentatives » : attendre le délai affiché. Changer son mot de passe ou poser la double authentification : /admin/profile. Code à 6 chiffres refusé : mettre l'heure du téléphone en automatique ; téléphone perdu : code de récupération, sinon transmettre.
- Un employé ne voit pas une page ou un bouton : c'est son rôle. Éditeur : routeurs, forfaits, tickets. Agent de vente : tickets seulement. Lecteur : consultation. Un administrateur change le rôle dans /admin/members ; s'il est limité à certaines agences, il ne voit que leurs routeurs. Invitation pas reçue : l'annuler et la refaire ; si l'e-mail échoue, le lien à transmettre s'affiche.
- Une page a disparu du menu : le « Menu simple » cache les pages avancées ; le décocher au bas du menu. /admin/atelier montre tous les outils. La langue se change au même endroit.
- Ranger les routeurs par agence : /admin/sites. Céder un routeur à un autre compte : /admin/router-transfers, l'équipe valide.
- Retirer ses gains : /admin/float, section « Retirer mes gains » (montant, compte, récapitulatif avec les frais, code à 6 chiffres). Il faut la double authentification et la clé de retrait, posée dans /admin/settings/payment-gateways ; un seul retrait en attente à la fois ; l'équipe le vérifie, puis une réserve de 1 h à 24 h permet encore de l'annuler. Le retrait en cours s'y suit étape par étape. Historique : /admin/float/retraits.
- « Vérification d'identité obligatoire » : au-delà d'un certain cumul de recharges ou de retraits ; /admin/verification. Les pièces passent par le canal privé indiqué, jamais par cette conversation.
- Recharge du portefeuille « en attente » : elle se confirme seule quand l'opérateur valide ; un dépôt manuel attend l'équipe. Débité sans crédit : transmettre l'heure, le montant et l'opérateur.
- /admin/float montre les soldes chez les passerelles et les retraits ; ce n'est pas le portefeuille (/admin/billing). Les ventes en espèces des agents sont dans /admin/transactions. Dépenses : /admin/expenses.
- Alertes pas reçues : /admin/settings/notifications, vérifier le numéro avec son indicatif, puis « Envoyer un essai ». Les SMS partent par la passerelle SMS du compte (/admin/settings/sms) : activée, clé valide, crédit non épuisé.`;
