---
name: SafeLinkHub
description: Console de gestion de réseaux WiFi MikroTik, claire et sobre
colors:
  foret: "#102F20"
  citron: "#D5F43B"
  blanc: "#FFFFFF"
  ivoire: "#F3F4EF"
  graphite: "#080B09"
  gris: "#6B716C"
  ligne: "#E1E4DC"
  succes: "#1E7A46"
  attention: "#8A5A00"
  erreur: "#B42318"
  courbe-1: "#0E6E3C"
  courbe-2: "#8A9E00"
typography:
  body:
    fontFamily: "Onest, system-ui, sans-serif"
rounded:
  xl: "0.75rem"
  2xl: "1rem"
  3xl: "1.25rem"
components:
  button-primary:
    backgroundColor: "{colors.foret}"
    textColor: "{colors.blanc}"
  button-primary-hover:
    backgroundColor: "{colors.citron}"
    textColor: "{colors.foret}"
  nav-active:
    backgroundColor: "{colors.citron}"
    textColor: "{colors.foret}"
---

# Design System: SafeLinkHub

## Overview

Un poste de contrôle clair : le menu vert forêt porte la marque, le contenu reste
blanc, et le citron montre où l'on est et ce qui réagit. Les jetons vivent dans
`src/app/globals.css`, sous `.console` ; le kit se voit sur `/admin/ui-kit`.

## Colors

- **Vert forêt** (#102F20) : menu, boutons, jauges, identité.
- **Citron** (#D5F43B) : élément choisi, survol, indicateurs. Toujours en aplat sous un texte sombre.
- **Blanc** (#FFFFFF) et **ivoire** (#F3F4EF) : surfaces, puis fonds secondaires.
- **Graphite** (#080B09) : texte et panneaux de contraste (`.console-graphite`).
- **Gris** (#6B716C) : descriptions et métadonnées.

**Règle du citron.** Sur blanc il ne fait que 1,25:1 : jamais en texte, en trait fin ou en barre de graphique.

**Règle des états.** Rouge et ambre ne disent que des états, toujours avec un mot. Les courbes prennent `--chart-1` et `--chart-2`.

## Typography

Onest partout. Chiffres tabulaires pour toute valeur comparable. Chasse fixe réservée aux adresses et identifiants.

Le rôle règle la taille, sous `.console` dans `globals.css` ; les pages gardent `text-2xl`, `text-lg`, `text-sm`…

| Rôle | Classe | Taille / interligne |
|---|---|---|
| Titre de page (`h1`) | `text-2xl` | 30/36 px, 26/32 sur téléphone |
| Section (`h2`) | `text-lg`, `text-base`, `text-sm` | 20/26, 18/24, 16/24 |
| Sous-titre (`h3`) | `text-base`, `text-sm` | 16/24, 15/22 |
| Paragraphe (`p`) | `text-sm` | 15/24, 65 caractères de large au plus sous le titre |
| Détail (`p`) | `text-xs` | 13/20 |
| Bouton, tableau, filtre | `text-sm` | 14/22 |

Titres en demi-gras (600). Rien sous 12 px. Un titre n'est jamais plus petit ni plus pâle que le texte qu'il annonce.

## Layout

Une colonne sur mobile, deux à quatre sur ordinateur. Cibles tactiles d'au moins 44 px pour les liens d'action. Aucun défilement horizontal de la page : un tableau défile dans son propre cadre, positionné `relative`.

## Elevation & Depth

Surfaces à plat, séparées par un filet (#E1E4DC). Pas de dégradé ni de verre.

## Shapes

Cadres à 1 rem, champs à 0,75 rem, boutons et filtres en pilule. Pas de carte dans une carte.

## Components

- **Boutons** : `Button` et `buttonClass` (`src/components/ui/Button.tsx`), une seule action pleine par zone.
- **Filtres** : `Segments`, `SearchField` (`src/components/ui/Filters.tsx`).
- **Choix en cartes** : `ChoiceCards` (`src/components/ui/ChoiceCards.tsx`), quand chaque option mérite une phrase ou un prix.
- **Assistant en étapes** : `StepRail`, `StepTitle` (`src/app/admin/atelier/assistant/StepFrame.tsx`).
- **Écran d'installation** : seule exception à la palette. `.terminal-pluie` (`globals.css`) et `PluieInstallation` : fond noir, verts phosphore, titres en VT323 (`.pixel`), angles vifs. À ne pas étendre aux autres écrans.
- **Module de l'Atelier** : `ModuleGrid` ; une fonction sans service derrière est marquée « À intégrer ».
- **État du moment** : `LiveStatus`, jauges qui nomment leur niveau et accès réellement vérifiés.

## Do's and Don'ts

- Dire l'état avec un mot, la couleur en plus.
- Demander confirmation avant de couper des clients.
- Montrer « Non relevé » plutôt qu'un zéro inventé.
- Ne pas simuler une opération, ni ajouter de titre décoratif au-dessus d'un titre.
