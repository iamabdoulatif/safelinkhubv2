#!/usr/bin/env bash
# Maintenance MANUELLE de safelinkhub.io (sur le VPS, en root) :
#   /root/slh-maintenance.sh on      → les visiteurs voient la page de maintenance
#   /root/slh-maintenance.sh off     → retour normal
#   /root/slh-maintenance.sh status
#
# Pose un routeur Traefik de priorité maximale devant slh-app. L'application
# continue de tourner : les chemins machine restent servis (API, portail captif
# et ses ressources, fichiers que les routeurs téléchargent), sinon les
# paiements et la synchro des routeurs s'arrêteraient pendant la maintenance.
# Le fournisseur fichier de Traefik est surveillé : effet en ~1 s.
set -euo pipefail
F=/docker/traefik/dynamic/maintenance-manual.yml

case "${1:-status}" in
  on)
    cat > "$F" <<'YML'
http:
  routers:
    safelinkhub-maintenance-manual:
      rule: >-
        (Host(`safelinkhub.io`) || Host(`www.safelinkhub.io`))
        && !PathPrefix(`/api`) && !PathPrefix(`/portal`)
        && !PathPrefix(`/_next`) && !PathPrefix(`/mikhmon-ui`)
        && !PathRegexp(`\.[A-Za-z0-9]+$`)
      entryPoints: [websecure]
      priority: 100000
      service: slh-maintenance@file
      tls:
        certResolver: letsencrypt
YML
    echo "maintenance ACTIVÉE — /root/slh-maintenance.sh off pour rouvrir" ;;
  off)
    rm -f "$F"; echo "maintenance désactivée" ;;
  status)
    [ -f "$F" ] && echo "maintenance manuelle : ACTIVE" || echo "maintenance manuelle : inactive" ;;
  *) echo "usage: $0 on|off|status" >&2; exit 1 ;;
esac
