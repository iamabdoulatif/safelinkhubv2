# Migration Vercel + AWS EC2 → VPS Hostinger

Runbook pour réhéberger l'app Next.js **et** le relay VPN sur le seul VPS
Hostinger (`31.97.153.83`, Ubuntu 24.04 + Docker + Traefik), domaine
`safelinkhub.io`. La base **Neon reste inchangée** (cloud, externe).

Fais un **snapshot du VPS avant chaque phase** (`hostinger-vps` / panel), et
garde l'EC2 allumé en secours jusqu'à la fin de la Phase 3.

---

## Phase 1 — App Next.js sur le VPS (sans toucher au VPN)

1. **CI** : le workflow `.github/workflows/deploy.yml` build l'image et la pousse
   sur `ghcr.io/<owner>/<repo>`. Vérifie que le repo autorise GHCR (Settings →
   Actions → Workflow permissions : *Read and write*).
2. **Sur le VPS**, prépare le dossier :
   ```bash
   mkdir -p ~/safelinkhub && cd ~/safelinkhub
   # copie deploy/docker-compose.yml ici, puis :
   cp /chemin/.env.example .env   # voir deploy/.env.example
   ```
3. **Remplis `.env`** (valeurs = ton projet Vercel actuel `vercel env pull`) :
   - toutes les vars Neon/`POSTGRES_*`/`DATABASE_URL*` (copie telles quelles),
   - `AUTH_SECRET`, `NEON_AUTH_BASE_URL`, `NEON_PROJECT_ID`,
   - **`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`** = `openssl rand -base64 32`
     (obligatoire en self-host, sinon les Server Actions cassent au rebuild),
   - `WG_RELAY_*` : au **début pointe encore l'EC2** (`WG_RELAY_HOST=3.221.39.207`,
     `WG_RELAY_PUBLIC_HOST=ec2-3-221-39-207.compute-1.amazonaws.com`) pour tester
     l'app isolément, on basculera en Phase 2,
   - **ne PAS** reporter `VERCEL_OIDC_TOKEN` (inutilisé par le code).
4. **Traefik** : confirme les 2 valeurs du template et mets-les dans `.env` :
   ```bash
   docker network ls                       # → TRAEFIK_NETWORK
   docker inspect traefik | grep -i certresolver   # → TRAEFIK_CERTRESOLVER
   ```
5. **Lance** :
   ```bash
   export APP_IMAGE=ghcr.io/<owner>/<repo>:latest
   docker compose pull && docker compose up -d
   docker compose logs -f app
   ```
6. **Cron** (remplace le cron Vercel `router-health-check`, 03:00) — timer systemd :
   ```ini
   # /etc/systemd/system/router-health.service  (ExecStart)
   curl -fsS -X GET https://safelinkhub.io/api/cron/router-health-check \
     -H "Authorization: Bearer <CRON_SECRET si la route en attend un>"
   # /etc/systemd/system/router-health.timer → OnCalendar=*-*-* 03:00:00
   ```
   Vérifie d'abord l'auth attendue dans `src/app/api/cron/router-health-check/route.ts`.

   **Décompte partagé des vouchers multi-routeurs** (toutes les 2 min) — units
   fournies dans `deploy/` :
   ```bash
   sudo cp deploy/voucher-expiry-sync.service deploy/voucher-expiry-sync.timer \
     /etc/systemd/system/
   # Ajuste EnvironmentFile= dans le .service si ton .env n'est pas /root/safelinkhub/.env
   sudo systemctl daemon-reload
   sudo systemctl enable --now voucher-expiry-sync.timer
   sudo systemctl start voucher-expiry-sync.service   # test manuel immédiat
   journalctl -u voucher-expiry-sync.service -n 20 --no-pager
   ```
   Cette route EXIGE `Authorization: Bearer $CRON_SECRET`
   (voir `src/app/api/cron/voucher-expiry-sync/route.ts`).

   **Accès WebFig/MikHmon sur les ports publics** — obligatoire pour que les
   liens `https://sN.safelinkhub.io:<port>` répondent :
   ```bash
   sudo cp deploy/relay-nginx-sync.service deploy/relay-nginx-sync.timer \
     /etc/systemd/system/
   # Ajuste EnvironmentFile= si ton .env n'est pas /root/safelinkhub-app/.env
   sudo systemctl daemon-reload
   sudo systemctl enable --now relay-nginx-sync.timer
   sudo systemctl start relay-nginx-sync.service   # synchronisation immédiate
   journalctl -u relay-nginx-sync.service -n 30 --no-pager
   ```
   Le service appelle `/api/internal/relay-nginx`, écrit les vhosts TLS dans
   `/etc/nginx/conf.d/slh-forwards.conf`, valide Nginx puis le recharge. Il
   utilise `CRON_SECRET`; si l'application n'est pas joignable par son domaine
   public depuis le VPS, définis `RELAY_NGINX_APP_URL` avec son URL interne.
7. **Test** avant bascule DNS : `curl -H 'Host: safelinkhub.io' http://31.97.153.83`
   ou un `/etc/hosts` temporaire. Le DNS apex pointe déjà le VPS, donc dès que le
   conteneur répond, `https://safelinkhub.io` sert l'app auto-hébergée.

---

## Phase 2 — Relay VPN EC2 → même VPS

1. Sur le VPS : `apt-get install -y wireguard openvpn`.
2. **Copie la config** depuis l'EC2 (préserve clés serveur + peers, donc les
   routeurs restent valides) :
   ```bash
   rsync -a ubuntu@3.221.39.207:/etc/wireguard/ /etc/wireguard/
   rsync -a ubuntu@3.221.39.207:/etc/openvpn/   /etc/openvpn/
   sysctl -w net.ipv4.ip_forward=1   # + rends-le persistant (/etc/sysctl.d)
   systemctl enable --now wg-quick@wg0 openvpn-server@server   # noms selon config
   ```
3. **Accès SSH du relay** : crée l'utilisateur `relay`, dépose la clé publique
   correspondant à `WG_RELAY_SSH_KEY_B64`, sudo NOPASSWD pour `wg`/`iptables`
   (comme sur l'EC2). L'app SSH en local → `WG_RELAY_HOST=127.0.0.1`.
4. **DNS** : ajoute `relay.safelinkhub.io` → `31.97.153.83` (enregistrement A).
5. **Bascule l'env app** : `WG_RELAY_HOST=127.0.0.1`,
   `WG_RELAY_PUBLIC_HOST=relay.safelinkhub.io`, `WG_RELAY_SSH_USER=relay`,
   puis `docker compose up -d`.
6. Ouvre le firewall Hostinger : UDP 51820 (WireGuard) et 1194 (OpenVPN), 80/443.
7. **Fais attendre les tunnels à nginx.** Il écoute sur `10.66.0.1` (`wg0`) et
   `10.67.0.1` (`tun0`). S'il démarre avant eux, il s'arrête en erreur et tous
   les liens WebFig/MikHmon tombent (vu au redémarrage du VPS le 29/12/2026).
   ```bash
   sudo install -D -m 0644 deploy/nginx.service.d/slh-tunnels.conf \
     /etc/systemd/system/nginx.service.d/slh-tunnels.conf
   # Adapte openvpn@server.service si ton unité OpenVPN porte un autre nom
   # (`systemctl list-units 'openvpn*'`).
   sudo systemctl daemon-reload
   systemctl show nginx -p After -p Restart   # doit citer wg-quick@wg0 et on-failure
   sudo systemctl start nginx                 # sans effet s'il tourne déjà
   ```

---

## Phase 3 — Cutover des routeurs déjà installés ⚠️

Les routeurs existants ont l'endpoint `ec2-...amazonaws.com` (nom AWS, non
repointable). **Tant que l'EC2 tourne**, on les repointe un par un vers
`relay.safelinkhub.io` via le tunnel encore actif :

- Script one-shot côté app : pour chaque routeur `connectToRouter(router)` puis
  `/interface/wireguard/peers/set [find interface=safelinkhub-wg0] endpoint-address=relay.safelinkhub.io`.
- Vérifie que chaque tunnel se rétablit sur le nouveau relay (handshake récent)
  **avant** d'éteindre l'EC2.
- Routeurs hors-ligne au moment du cutover = orphelins → à réparer manuellement
  ensuite (réinstall du tunnel).

---

## MikHmon Online — routeurs sans Container (RB951, hEX, wAP legacy)

Un MikroTik MIPS ne reçoit **jamais** de conteneur, bridge `DOCKERS`, veth ou
redirection NAT MikHmon. Lors de l'activation de MikHmon dans l'application,
une instance isolée est créée sur le relais VPS et est joignable par son domaine
HTTPS, par exemple `https://rb951-korhogo-14174000.mikhmon.safelinkhub.io`.
L'instance parle à l'API RouterOS exclusivement au travers du tunnel VPN.

Avant d'activer ce parcours pour le premier routeur, un administrateur VPS doit :

1. Vérifier que Docker et Traefik sont disponibles sur le relais, et que
   l'utilisateur SSH configuré par `WG_RELAY_SSH_USER` peut démarrer/supprimer
   les conteneurs MikHmon sur le réseau Docker supervisé par Traefik, sans
   disposer d'un accès shell général.
2. Ajouter l'enregistrement DNS wildcard
   `*.mikhmon.safelinkhub.io` vers l'adresse publique du VPS.
3. Vérifier que Traefik détient un certificat wildcard pour
   `*.mikhmon.safelinkhub.io` via Cloudflare DNS-01. Les sous-domaines sont
   ensuite découverts par les labels Traefik de chaque instance ; aucun vhost
   Nginx ni certificat par routeur n'est créé.
4. Ajouter `MIKHMON_CLOUD_BASE_DOMAIN=mikhmon.safelinkhub.io` et, si besoin,
   `MIKHMON_CLOUD_IMAGE` dans l'environnement de l'application.
5. Appliquer la migration, après sauvegarde de la base :
   ```bash
   node --env-file=.env.local scripts/run-sql.mjs scripts/add-mikhmon-cloud-instances.sql
   ```
6. Déployer l'application. À l'activation, Traefik découvre automatiquement
   l'instance cloud et sert son sous-domaine HTTPS.

Recette pilote : activer MikHmon pour un RB951 connecté, ouvrir son domaine
HTTPS, créer un voucher, vérifier que l'API passe par le tunnel, puis confirmer
sur le routeur l'absence de `/container`, de veth `MIKHMON` et de règles NAT
MikHmon. Ni le DNS ni le certificat ne sont créés par une Server Action.

---

## Phase 4 — Décommission

- Confirme TLS Traefik OK sur `https://safelinkhub.io`.
- Retire le projet de Vercel (ou laisse-le en fallback quelques jours).
- Snapshot final de l'EC2, puis stop/terminate.

---

## Ce qu'on perd en quittant Vercel
Preview deployments, CI/CD managé, edge/CDN, WAF/DDoS, TLS 100 % managé,
scaling auto. Traefik gère le TLS ; le reste (uptime, sécurité, mises à jour du
VPS, sauvegardes) devient ta responsabilité.

## Page de maintenance (`deploy/maintenance/`)

Installée sur le VPS le 06/12/2026 :

- **Conteneur `slh-maintenance`** (nginx:alpine, `127.0.0.1:8099`) : sert `/root/slh-maintenance/index.html` en **503** pour toute URL.
- **Filet automatique** : `/docker/traefik/dynamic/maintenance-fallback.yml` = routeur Traefik de priorité 1 sur `safelinkhub.io`. Dès que `slh-app` n'est pas routable (arrêté pendant la bascule, ou `HEALTHCHECK` pas encore « healthy » — voir le `Dockerfile`), les visiteurs voient la page au lieu d'un 404/502. `/root/deploy-slh-ghcr.sh` attend la santé du conteneur avant son test de page d'accueil, et pose sur le routeur de `slh-app` le middleware `slh-maintenance-errors@file` (502-504 de `docker stop` → page en 503).
- **Maintenance manuelle** : `/root/slh-maintenance.sh on|off|status`. Bloque les pages humaines ; `/api`, `/portal`, `/_next`, `/mikhmon-ui` et les fichiers statiques restent servis (paiements, portail captif, routeurs).
  `on` affiche un **lien d'accès admin** (`/__acces-maintenance/<jeton>`, jeton neuf à chaque `on`) : l'ouvrir pose le cookie `slh_maint` (12 h) et redirige vers `/admin` ; ce navigateur voit alors le site normal. `status` réaffiche le lien.

Modifier la page : éditer `deploy/maintenance/index.html`, puis `scp` vers `/root/slh-maintenance/index.html` (lu à chaque requête, pas de redémarrage). Modifier `nginx.conf` : l'écrire **en place** (`cat … | ssh … 'cat > /root/slh-maintenance/nginx.conf'`, montage d'un fichier = même inode) puis `docker exec slh-maintenance nginx -s reload`.

## Sécurité du bord : Cloudflare + verrou d'origine (`deploy/security/`)

En place depuis le 10/12/2026.

- **Verrou d'origine** : `/root/slh-origin-lock.sh` écrit `/docker/traefik/dynamic/origin-lock.yml`. `safelinkhub.io` et `www` ne répondent qu'aux adresses de Cloudflare et au VPS ; viser l'IP du serveur donne 403. Les autres sous-domaines ne passent pas par Cloudflare et ne sont pas concernés. Annuler = supprimer le fichier (effet en ~1 s). Si de vrais visiteurs reçoivent 403 : Cloudflare a publié de nouvelles plages, relancer le script.
- **Règles Cloudflare** (zone `safelinkhub.io`, Sécurité → Règles) : `/api/cron/` et `/api/internal/` réservés au VPS ; chemins et outils de pirates bloqués (`.env`, `.git`, `*.php`, `*.sql`, sqlmap…) — donc **ne jamais servir de `.php` ou `.sql` public** ; vérification pour Tor sur `/auth` et `/admin` ; 300 requêtes / 10 s par IP, hors `/admin`, portail, paiements et routeurs (une page d'admin en envoie plus de 100 d'un coup).
- **Chiffrement** : TLS 1.2 minimum, mode Full (strict).
- **À laisser désactivés** : *Bot Fight Mode* (bloquerait les routeurs et les webhooks de paiement) et *Always Use HTTPS* (casserait le renouvellement Let's Encrypt, en HTTP).
## Sauvegarde nocturne sur le VPS

Sur un VPS où le service et le timer `router-backup` existent déjà, installer
la surcharge pour appeler Next.js depuis le conteneur, sans passer par le proxy.
Conserver un seul déclencheur à 02 h 30 UTC. Vérifier avec `crontab -l` que
`slh-cron router-backup` ne lance pas une seconde passe.

```sh
sudo install -D -m 0644 deploy/router-backup.cjs /usr/local/lib/slh/router-backup.cjs
sudo install -D -m 0644 deploy/router-backup.service.d/local.conf /etc/systemd/system/router-backup.service.d/local.conf
sudo systemctl daemon-reload
sudo systemctl enable --now router-backup.timer
sudo systemctl list-timers router-backup.timer
sudo journalctl -u router-backup.service -n 10
```

Le script utilise le secret du conteneur et retente une fois chaque échec
explicite, en série. Un échec persistant fait échouer le service. Ne pas
relancer le lot entier pour un seul appareil, la rétention est de deux captures.

Sur le VPS de production, la crontab de root exécute déjà `router-health-check`,
`voucher-expiry-sync` et `conversion-alert` via `slh-cron`. Ne pas activer les
timers systemd correspondants en parallèle. Les instructions de la phase 1
concernent un serveur neuf sans ces entrées. Vérifier les réponses et les
horaires dans `/var/log/slh-cron.log`.
