# Suivi des demandes de tickets (n8n)

Un client a perdu son ticket, ou le voit refusé, et Noura n'a aucune preuve : il touche « Demander au responsable ». Ce workflow veille à ce que la demande aboutisse.

| Étape | Quand | Ce que fait SafeLinkHub |
|---|---|---|
| `rapprocher` | à la création ; reprise par n8n si la borne ne répondait pas, pendant 1 h | cherche le ticket du téléphone (adresse MAC, carnet des appareils). Preuve suffisante : ticket rendu seul. Même modèle : proposé au responsable |
| `alerte` | à la création ; reprise par n8n si l'envoi a échoué | e-mail aux membres, SMS ou WhatsApp selon les réglages |
| `rappel` | 10 min, puis 1 h sans réponse, entre 7 h et 22 h (Abidjan) | même envoi, marqué « rappel » |
| `client` | dès que le responsable a répondu, si le client a laissé un numéro | un SMS sans le code, si les SMS sont activés |
| `expirer` | 48 h sans réponse | la demande se ferme |

## Le workflow : `demandes-workflow.json`

1. **Chaque minute** : planification.
2. **Lire les étapes à faire** : GET `/api/internal/n8n/demandes` → `{ etapes: [{ id, etape }] }`, 20 au plus.
3. **Une ligne par étape**.
4. **Exécuter l'étape** : POST `{ id, etape }`. 503 = à reprendre au passage suivant.
5. **Chaque nuit** (3 h 20) → **Effacer les vieilles traces** : carnet des téléphones et tickets protégés au-delà de 45 jours, demandes au-delà de 90 jours.

- **Doublons** : une étape est prise une seule fois en base avant l'envoi.
- **Reprises** : 3 essais par envoi, puis on passe à la suite.
- **n8n arrêté** : la première alerte part quand même (l'application l'envoie elle-même) et le responsable peut répondre. Les rappels et le SMS au client attendent le retour de n8n.

## Sécurité

- n8n ne reçoit que des identifiants : ni code, ni numéro, ni message, ni accès aux routeurs.
- Il ne choisit jamais un ticket. SafeLinkHub le rend seul uniquement avec les preuves de Noura : même adresse MAC, ou nom propre à l'appareil dont l'ancienne adresse est partie. Sinon, un membre qui a le droit « tickets » décide.
- Un modèle de téléphone identique (« TECNO-POP-10 ») est un indice, jamais une preuve : plusieurs clients ont le même.
- Le SMS au client ne contient pas le code, car son numéro n'est pas vérifié.

## Installer

Après la mise en ligne de SafeLinkHub, sur le serveur : `bash import-demandes.sh demandes-workflow.json`. n8n redémarre (environ 20 s). Retour arrière : en tête du script.
