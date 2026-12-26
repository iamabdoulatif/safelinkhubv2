# Refonte de l'interface : diagnostic et compte rendu

État au 26 décembre 2026, branche `feat/refonte-interface`.

## Constats de départ

- Tout avait le même poids : une panne ne ressortait pas parmi les chiffres.
- Les outils réseau étaient dispersés entre menus, onglets et dialogues.
- La fiche routeur montrait des compteurs enregistrés, sans dire leur âge.
- Une configuration s'appliquait sans comparaison ni accord explicite.

## Ce qui a changé

| Lot | Résultat | Où |
|---|---|---|
| Système graphique | Palette officielle, Onest, règles dans `DESIGN.md` | `src/app/globals.css` |
| Tableau de bord | État du parc, débit, activité, à faire ensuite | `src/app/admin/NetworkNow.tsx` |
| Navigation | Espaces WiFi Zone, Entreprise, Réseau ; menu simple | `src/components/AdminSidebar.tsx` |
| Atelier | Modules rangés par usage, recherche, disponibilité réelle | `src/app/admin/atelier` |
| Assistant | Huit étapes : besoin, routeur, copie, réglages, vérification, comparaison, accord, résultat | `src/app/admin/atelier/assistant` |
| Fiche routeur | Mesures en direct, accès réellement testés, actions par usage, historique | `src/app/admin/router/[id]` |
| WiFi et Entreprise | Parcours de vente ; sites, droits, surveillance | `src/app/admin/wifi`, `src/app/admin/entreprise` |

## À intégrer (aucun service derrière, signalé comme tel à l'écran)

WiFi entreprise par identifiant, VLAN, pare-feu, VPN entre sites, caméras,
bâtiments et étages, switches et points d'accès, rapports Telegram.

## Vérifications

- Installation « Hotspot simple » exécutée de bout en bout sur un MikroTik
  virtuel (RouterOS 7.25) : hotspot, adresses, prises et tarifs relus dans le routeur.
- Parcours Mobile Money et accès à distance suivis jusqu'à l'accord, non appliqués.
- Deux arrivées internet : arrêt attendu à la vérification, moteur non configuré sur le banc.
- Largeurs 390, 820 et 1440 ; comptes administrateur, lecture seule et vide.
- Accessibilité WCAG A et AA (axe) sur les écrans refaits.

## Limites connues

- Envoi des pages du portail non vérifié : il exige une adresse `https`, absente du banc.
- Portail captif et modèles de tickets inchangés, ils gardent les anciens verts, très proches.
