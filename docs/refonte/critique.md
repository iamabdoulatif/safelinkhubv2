# Critique de la refonte

⚠️ DEGRADED: single-context (une seule personne a mené la revue et lu le détecteur, sans second avis isolé)

26 décembre 2026, outil Impeccable. Écrans lus : tableau de bord, Atelier, assistant,
fiche routeur, WiFi Zone, Entreprise, en 1440 et 390 px, compte rempli et compte vide.

## Note : 27 sur 40, avant les corrections ci-dessous

| # | Critère | Note | Point principal |
|---|---|---|---|
| 1 | État visible | 3 | Un routeur à installer était compté en rouge (F3) |
| 2 | Langage courant | 3 | Winbox, WebFig, SSH sans explication (F7) |
| 3 | Liberté | 2 | Recharger l'assistant effaçait tout (F1) |
| 4 | Cohérence | 2 | Deux couleurs de bouton principal, deux mots pour un ticket (F4, F5) |
| 5 | Prévention des erreurs | 3 | Copie, comparaison et accord avant d'écrire |
| 6 | Reconnaître | 3 | Raccourcis en double sur la fiche (F8) |
| 7 | Rapidité | 2 | Ni raccourci clavier, ni action groupée (F12) |
| 8 | Sobriété | 3 | Mots seuls en fin de paragraphe (F10) |
| 9 | Sortie d'erreur | 3 | Chaque blocage dit quoi faire |
| 10 | Aide | 3 | Noura et le support restent accessibles |

L'interface est propre au produit : les zones, leurs clients et leurs pannes
tiennent le premier rang, et l'accord avant écriture se voit.

Détecteur : 2 mots seuls et 1 contraste insuffisant par largeur au plus sur les pages ;
4 avis dans le code, dont 3 couleurs voulues (aperçus de portail, bandeau de consentement).

## Constats

| ID | Gravité | Où | Constat | Suite |
|---|---|---|---|---|
| F1 | P1 | Assistant | Un rechargement faisait tout ressaisir | Corrigé : « Reprendre », dans le même onglet |
| F2 | P1 | Assistant, fiche routeur | Restent en français quand la console est en anglais | Corrigé ; restent en français les lignes techniques du journal d'installation et le panneau « capport » réservé au superadmin |
| F3 | P2 | Tableau de bord | Routeur à installer montré en panne | Corrigé : gris |
| F4 | P2 | Fiche, onglet Santé | Boutons noirs à côté de boutons verts | Corrigé : vert forêt partout |
| F5 | P2 | Tableau de bord | « Vouchers » ici, « tickets » ailleurs | Corrigé : « tickets » |
| F6 | P2 | Atelier | « Accord » en citron se lisait « vous êtes ici » | Corrigé : blanc |
| F7 | P2 | Fiche, accès | Outils nommés sans dire à quoi ils servent | Corrigé : une ligne chacun |
| F8 | P2 | Fiche | Assistant et accès à distance proposés deux fois | Corrigé |
| F9 | P2 | Champs de saisie | Texte d'invite trop pâle (3,0 pour 4,5) | Corrigé |
| F10 | P3 | Paragraphes | Dernier mot seul sur sa ligne | Corrigé là où le navigateur sait le faire |
| F11 | P3 | Chargement | Points qui rebondissent | Corrigé |
| F12 | P3 | Parc | Ni raccourci clavier, ni action sur plusieurs routeurs | Ouvert |
| F13 | P3 | Petits graphiques | Noms de mois coupés sur écran étroit | Ouvert |
| F14 | P3 | Fiche sur téléphone | Premier onglet collé au bord | Corrigé |
