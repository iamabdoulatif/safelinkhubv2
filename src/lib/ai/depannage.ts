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
 */
export const DEPANNAGE = `### Liaison et routeur hors ligne
- Routeur « hors ligne » : alimentation, internet de la box, câble du port 1 (WAN). Il revient seul en 5 minutes environ. Si le Wi-Fi des clients marche mais que le routeur reste hors ligne, la liaison est coupée : le débrancher 10 secondes, puis recoller la commande d'installation (/admin/settings/router-setup) dans New Terminal.
- Routeur « BLOQUÉ », ou script d'installation réussi mais routeur jamais en ligne : le tunnel marche, le numéro de série appartient à un autre compte (revente, boîtier déjà lié ailleurs). Réinstaller n'y change rien. Client : « Demander le déblocage » sur la page du routeur. Superadmin : « Transférer le boîtier vers ce routeur », sur la même page.
- « Connexion refusée » ou « mauvais port API » : le port API a été changé sur le routeur ; l'onglet Santé propose « Corriger le port API ».
- « invalid user name or password » venant de SafeLinkHub : le compte safelinkhub-api a été supprimé ou modifié sur le routeur ; recoller la commande d'installation le recrée.
- En ligne mais données figées depuis des heures, lectures longues qui n'aboutissent pas : le fournisseur d'accès perd les gros paquets ; transmettre à l'équipe.
- Port 1 nommé E1-WAN-FAI au lieu de ether1 : normal, c'est l'auto-setup.
- Tous les ports et le Wi-Fi éteints d'un coup : verrouillage du routeur posé depuis sa fiche ; le déverrouiller au même endroit.
- RouterOS 6 qui ne se relie pas : le fournisseur bloque souvent le port du tunnel ; passer en RouterOS 7, sinon transmettre.
### Installation
- MikroTik neuf, « device-mode » ou « not allowed by device-mode » : la commande demande UNE coupure de courant ; débrancher puis rebrancher dans les 10 minutes, l'installation reprend seule.
- « resolving error » ou commande expirée : la commande est valable 2 heures ; en régénérer une.
- Installation au téléphone : le Terminal de WebFig refuse le collage ; suivre /admin/settings/router-setup/telephone (un seul collage dans System > Scripts).
- Mot de passe d'usine : sur l'étiquette sous le routeur ; l'écran d'ajout le lit avec l'appareil photo.
- MikHmon sur le routeur : possible seulement avec un processeur ARM. hAP ax³, L009 et Chateau PRO ax veulent une clé USB ; si elle n'est pas en ext4, l'auto-setup demande l'accord à l'écran avant de l'effacer ; hAP ax² et hAP ax lite utilisent leur mémoire interne. Les autres modèles : MikHmon en ligne (/admin/mikhmon-online).
- « not enough permissions » : il manque des droits au compte de service ; [api-policy], qui demande une seule fois le compte admin du routeur.
### Portail captif
- Le portail ne s'affiche plus, seuls les appareils déjà connus se reconnectent : le DNS interne du hotspot est bloqué ; [hotspot-relance]. Si des clients sont connectés mais sans internet au même moment, c'est la même panne.
- « Le réseau présente des problèmes de sécurité » ou alerte de certificat : [portal-tls].
- « Connexion à safelinkhub.io impossible depuis ce WiFi », logos ou paiement qui ne chargent pas : [walled-garden].
- « Routeur inconnu » au paiement, ou anciens tarifs affichés : le portail posé sur le routeur est périmé ; fiche du routeur > Maintenance > Réappliquer le portail.
- « Redémarrage refusé », « not enough permissions (9) » au redémarrage : le droit de redémarrer manque ; reproposer [redemarrage], qui se l'accorde lui-même ou demande une seule fois le compte admin du routeur.
- « cannot open file: permission denied » en posant le portail : droits manquants ; [api-policy], puis réappliquer le portail.
- Sur Android, la petite fenêtre « Se connecter au réseau » se ferme pendant le paiement : rouvrir la page dans le navigateur, le paiement reprend où il en était.
### Tickets
- « invalid username or password » avec un bon code : code d'une autre zone, faute de frappe, ou ancien portail qui n'acceptait pas le copier-coller (réappliquer le portail). Vérifier avec diagnostic_ticket.
- Le code marche sur un seul téléphone, ou plus après quelques jours : ticket attaché à un appareil ; [tickets-mac]. Pour vendre un code utilisable sur plusieurs appareils : /admin/packages, nombre d'appareils du forfait.
- Sur le portail, Noura aide aussi les clients (interrupteur par routeur : /admin/settings/captive-templates). Elle retrouve un ticket perdu, papier ou en ligne, depuis le téléphone qui l'a déjà connecté. Elle débloque un ticket seulement pour le PREMIER téléphone qui l'a connecté, deux fois par jour au plus : l'autre appareil est déconnecté, la durée utilisée reste comptée. Même geste pour un client revenu avec une nouvelle adresse MAC, si l'ancienne n'est plus sur le Wi-Fi. Pour tout autre téléphone, c'est au gérant de décider.
- « no more sessions are allowed » : le code est déjà connecté ailleurs ; déconnecter l'autre appareil ou augmenter le nombre d'appareils du forfait.
- Tickets qui n'expirent jamais : dates écrites dans un format que le balayage ne lit pas (RouterOS 7.24 et plus) ; [ticket-expiry]. Si le balayage est arrêté : [expiry-sweep]. Un commentaire libre posé à la main sur un ticket neuf empêche aussi son décompte.
- Le décompte d'un ticket démarre à la première connexion, pas à l'impression.
- « Mon nouveau code ne sert à rien » : l'appareil est reconnecté avec son ancien code ; se déconnecter (page de statut du portail) puis saisir le nouveau.
- Plus d'adresse IP pour les nouveaux clients : réserve d'adresses pleine ; attendre la libération des baux, agrandir la plage, ou transmettre.
- Heure fausse sur le routeur : les expirations deviennent fausses ; vérifier l'heure (System > Clock, NTP Client).
### Paiement
- Payé sans code : ventes_portail dit si la commande est payée. Payée : le code part dès que le routeur revient en ligne, et la page de paiement l'affiche. Sinon : transmettre avec l'heure, le montant et l'opérateur.
- « pending » : le client n'a pas validé ; aucun argent reçu.
- MTN MoMo ou Moov « expiration de session » : l'application veut internet et le client n'a pas encore payé ; activer ses données mobiles le temps de valider, ou valider par USSD.
- Orange Money : le code de paiement s'obtient par USSD avant de valider.
- Passerelle de paiement par zone et retrait des gains : réglages de paiement de l'organisation ; ne jamais demander les clés.
### MikHmon
- « MikroTik Not Connected » ou tableau de bord vide : mot de passe périmé dans la session ; [mikhmon-session]. Si cela persiste : l'API refuse le conteneur ; [mikhmon-api-access].
- Erreur 502, page blanche, MikHmon injoignable : conteneur arrêté ; [mikhmon-start]. S'il retombe : MikHmon relit des milliers de ventes sur un petit routeur ; supprimer les anciens mois du rapport des ventes, puis transmettre.
- Tout est à refaire après chaque coupure de courant : MikHmon installé en mémoire vive ; [mikhmon].
- « exited with status 255 », « Permission denied » (surtout RouterOS 7.20), ou MikHmon disparu après une mise à jour : mettre RouterOS à jour, puis fiche du routeur > Maintenance > Réinstaller MikHmon. Les ventes et les tickets restent sur le routeur.
- http://10.0.0.1:8087 renvoie au portail : fiche du routeur > Maintenance > Accès local.
- Accès distant à MikHmon en panne alors que le conteneur tourne : [mikhmon-access].
- Un vendeur voit « session routeur introuvable » : son compte pointe vers une ancienne session ; le recréer dans MikHmon, sinon transmettre.
- Rapport du mois vide : ouvrir le rapport des ventes sans choisir de mois.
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
- Mise à jour RouterOS : fiche > Maintenance > Mettre à jour ; elle suit aussi le firmware. Quelques minutes, à faire hors des heures de vente. « getting changelog... » n'est pas une erreur.
- Sauvegardes : une copie chaque nuit, routeur allumé ; /admin/router/backups pour en faire une tout de suite.
- Restaurer un fichier .backup : même appareil, et version RouterOS égale ou plus récente ; jamais de RouterOS 6 vers 7. Pour un routeur de remplacement : la sauvegarde SafeLinkHub.
### Accès à distance
- Un lien WinBox, WebFig, SFTP ou MikHmon ne s'ouvre pas : routeur hors ligne, ou accès expiré ; vérifier avec acces_routeur, prolonger dans /admin/remote-access.
- WinBox : coller l'adresse avec son port dans « Connect To ». WebFig et MikHmon : toujours en https.
- Fichiers du routeur (« FTP ») : à distance, FileZilla avec le protocole SFTP, jamais FTP simple.`;
