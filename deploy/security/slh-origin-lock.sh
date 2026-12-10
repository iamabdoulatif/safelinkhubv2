#!/usr/bin/env bash
# Génère /docker/traefik/dynamic/origin-lock.yml
set -euo pipefail
CF=$(curl -fsS https://www.cloudflare.com/ips-v4; echo; curl -fsS https://www.cloudflare.com/ips-v6)
[ "$(printf '%s\n' "$CF" | grep -c /)" -ge 20 ] || { echo "liste Cloudflare incomplète" >&2; exit 1; }
LOCAL="127.0.0.0/8 ::1 172.16.0.0/12 10.66.0.0/24 10.67.0.0/24 31.97.153.83 2a02:4780:7:1070::1"
RULE='(Host(`safelinkhub.io`) || Host(`www.safelinkhub.io`))'
for ip in $CF $LOCAL; do RULE="$RULE && !ClientIP(\`$ip\`)"; done
cat > /root/origin-lock.yml.new <<YML
# Verrou d'origine (10/12/2026) : safelinkhub.io n'est servi qu'aux adresses
# de Cloudflare (et au serveur lui-même). Un attaquant qui vise directement
# 31.97.153.83 pour contourner le pare-feu Cloudflare reçoit 403.
# Les autres sous-domaines (relais, VPN, webmail…) ne sont pas concernés.
# Annuler : supprimer ce fichier (rechargement à chaud, ~1 s).
# Si Cloudflare publie de nouvelles plages : relancer /root/slh-origin-lock.sh.
http:
  routers:
    safelinkhub-origin-lock:
      rule: '$RULE'
      entryPoints: [websecure]
      priority: 200000
      middlewares: [slh-origin-deny]
      service: noop@internal
      tls: {}
  middlewares:
    slh-origin-deny:
      ipAllowList:
        sourceRange: ["127.0.0.1/32"]
YML
mv /root/origin-lock.yml.new /docker/traefik/dynamic/origin-lock.yml
echo "verrou posé"
