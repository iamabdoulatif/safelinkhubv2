# Noura + n8n + Mistral

## Ce que fait le lien

1. Toutes les 5 minutes, le contrôle de santé de SafeLinkHub relève les routeurs, comme avant. La **veille** compare chaque relevé au précédent et ouvre ou ferme des incidents (`noura_incidents`). Elle ne contacte aucun routeur de plus.
2. n8n prend les incidents pas encore expliqués, les soumet à Mistral et rend l'avis à SafeLinkHub.
3. Noura en parle dans son accueil et les détaille avec son outil `incidents_reseau`. Un correctif passe toujours par sa carte et l'accord de l'utilisateur.
4. Quand la mesure redevient normale, l'incident se ferme. Si un correctif avait été appliqué, son résultat compte pour les prochains avis.

n8n arrêté ou Mistral en panne : les incidents restent visibles, sans avis. Noura, sa voix et ses correctifs ne passent pas par n8n.

## Incidents détectés

| Genre | Seuil | Correctifs que Mistral peut proposer |
|---|---|---|
| `hors_ligne` | muet depuis 15 min | aucun (rien n'est possible à distance) |
| `coupures` | 3 pertes de liaison en 24 h | aucun |
| `redemarrages` | 3 redémarrages en 24 h (lus dans l'uptime) | aucun : vérifier l'alimentation d'abord |
| `processeur` | 90 % sur 3 relevés de suite | `throughput`, `cap`, `redemarrage` |
| `memoire` | 90 % sur 3 relevés de suite | `tickets-expires`, `menage`, `redemarrage` |
| `mikhmon` | arrêté sur 3 relevés de suite | `mikhmon-start` |

Si plus de la moitié du parc en ligne tombe d'un coup (5 routeurs au moins), la veille s'abstient : c'est la liaison du serveur.

## Le workflow : `noura-workflow.json`

| Nœud | Réglages | Entrée → sortie | En cas d'erreur |
|---|---|---|---|
| Toutes les 5 minutes | planification | — | n8n arrêté : reprend au passage suivant |
| Prendre les incidents | POST `/api/internal/n8n/noura`, 20 s | → `{ incidents: [...] }`, 5 au plus | l'exécution s'arrête et reste dans le journal |
| Préparer les demandes | code | incident → consigne + schéma JSON imposé | aucun incident : fin |
| Demander à Mistral | POST chat completions, `mistral-medium-latest`, 45 s, un appel par seconde | → réponse | continue ; l'incident sera repris |
| Lire les avis | code | réponse → `{ id, avis }` | réponse illisible écartée |
| Rendre les avis | PUT `/api/internal/n8n/noura`, 2 essais | → `{ ok: true }` | continue ; l'incident sera repris |

- **Doublons** : un incident pris est réservé 10 minutes ; seul le premier avis rendu est gardé.
- **Reprises** : 3 essais par incident, puis abandon.
- **Variables** : `N8N_INTERNAL_TOKEN` et `MISTRAL_API_KEY`, déjà présentes dans SafeLinkHub. Le workflow n'en lit aucune : elles vivent dans deux credentials n8n.
- **Changer de modèle** : ligne `model` du nœud « Préparer les demandes ».

## Sécurité

- n8n n'a ni accès aux routeurs, ni à la base, ni aux mots de passe.
- Mistral reçoit le modèle du routeur, les mesures et les fiches de dépannage. Ni nom, ni adresse, ni code de ticket, ni client.
- L'avis reçu est une donnée : champs et longueurs vérifiés, liens retirés, correctif gardé seulement s'il est permis pour ce genre d'incident.
- Chaque compte ne voit que ses routeurs, et un membre limité que ses sites.

## Installer

Après la mise en ligne de SafeLinkHub, sur le serveur :

```bash
bash import-noura.sh noura-workflow.json
```

n8n redémarre (environ 20 s). Les autres workflows ne sont pas modifiés. Retour arrière : en tête du script.

## Audit : le cahier des charges face à l'existant

| Workflow demandé | État | Où |
|---|---|---|
| 001 Accueil, bilan de santé | fait, complété ici | `accueil.ts`, GET `/api/admin/agent` |
| 002 Surveillance du parc | existait | cron `router-health-check` |
| 003 Détection d'anomalies | **ajouté** | `veille.ts` |
| 004 Diagnostic Mistral | **ajouté** par n8n ; en direct dans la discussion : existait | ce workflow, `saas-agent.ts` |
| 005 Recherche documentaire | partiel : fiches choisies par genre de panne, sans base vectorielle | `depannage.ts` |
| 006 Réparation contrôlée | existait ; reste hors de n8n | `router-fixes.ts` |
| 007 Vérification après réparation | **ajouté** : par la mesure suivante | `veille-incidents.ts` |
| 008 Installation MikHmon | existait ; reste hors de n8n | auto-setup |
| 009 Stocks de tickets | à faire | — |
| 010 USB et électricité | partiel : redémarrages répétés. Une coupure de courant et un blocage se ressemblent ; l'état de la clé USB n'est pas suivi | `veille.ts` |
| 011 Vocal | existait ; hors de n8n, qui ajouterait de l'attente | `transcription.ts` |
| 012 Gestes | existait ; dans le navigateur | assistant Noura |
| 013 Apprentissage | partiel : résultats réels des correctifs, préférences de l'utilisateur | `veille-incidents.ts`, `memoire.ts` |
| 014 Notifications | partiel : routeur hors ligne par e-mail, SMS, WhatsApp. Les nouveaux incidents n'envoient rien | `notification-prefs.ts` |
| 015 Échecs, retours arrière | partiel : reprises et échecs suivis ; pas de retour arrière automatique sur un routeur | ce workflow |

Tableau de bord des incidents : à faire. Aujourd'hui, ils se lisent dans Noura.

**Managed Agents de Mistral** (préversion, lue le 26/12/2026) : pilotage en Python seulement, sans appel web documenté. Le lien utilise donc le même compte Mistral par son API classique.
