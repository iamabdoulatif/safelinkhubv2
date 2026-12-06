#!/usr/bin/env bash
# Maintenance MANUELLE de safelinkhub.io (sur le VPS, en root) :
#   /root/slh-maintenance.sh on      → les visiteurs voient la page de maintenance
#   /root/slh-maintenance.sh off     → retour normal
#   /root/slh-maintenance.sh status  → état + lien d'accès admin
#
# Pose un routeur Traefik de priorité maximale devant slh-app. L'application
# continue de tourner : les chemins machine restent servis (API, portail captif
# et ses ressources, fichiers que les routeurs téléchargent), sinon les
# paiements et la synchro des routeurs s'arrêteraient pendant la maintenance.
# Le fournisseur fichier de Traefik est surveillé : effet en ~1 s.
#
# ACCÈS ADMIN : `on` tire un jeton aléatoire et affiche un lien
# https://safelinkhub.io/__acces-maintenance/<jeton>. L'ouvrir pose le cookie
# slh_maint (12 h, HttpOnly, Secure) puis redirige vers /admin ; tout
# navigateur qui porte ce cookie voit le site normal. Le jeton change à chaque
# `on` et le cookie ne sert plus à rien après `off`. Ne partager le lien
# qu'avec les personnes qui doivent travailler pendant la maintenance.
set -euo pipefail
F=/docker/traefik/dynamic/maintenance-manual.yml

link() { sed -n 's/^# lien: //p' "$F"; }

case "${1:-status}" in
  on)
    T=$(openssl rand -hex 16)
    cat > "$F" <<YML
# lien: https://safelinkhub.io/__acces-maintenance/$T
http:
  routers:
    safelinkhub-maintenance-manual:
      rule: >-
        (Host(\`safelinkhub.io\`) || Host(\`www.safelinkhub.io\`))
        && !PathPrefix(\`/api\`) && !PathPrefix(\`/portal\`)
        && !PathPrefix(\`/_next\`) && !PathPrefix(\`/mikhmon-ui\`)
        && !PathRegexp(\`\\.[A-Za-z0-9]+$\`)
        && !HeaderRegexp(\`Cookie\`, \`(^|;\\s*)slh_maint=$T(;|$)\`)
      entryPoints: [websecure]
      priority: 100000
      service: slh-maintenance@file
      tls:
        certResolver: letsencrypt
    # Lien d'accès : pose le cookie ; nginx répond 302 → /admin.
    safelinkhub-maintenance-access:
      rule: Host(\`safelinkhub.io\`) && Path(\`/__acces-maintenance/$T\`)
      entryPoints: [websecure]
      priority: 100001
      middlewares: [slh-maint-cookie]
      service: slh-maintenance@file
      tls:
        certResolver: letsencrypt
  middlewares:
    slh-maint-cookie:
      headers:
        customResponseHeaders:
          Set-Cookie: "slh_maint=$T; Path=/; Max-Age=43200; Secure; HttpOnly; SameSite=Lax"
YML
    echo "maintenance ACTIVÉE — /root/slh-maintenance.sh off pour rouvrir"
    echo "accès admin (12 h, à garder pour vous) : $(link)" ;;
  off)
    rm -f "$F"; echo "maintenance désactivée" ;;
  status)
    if [ -f "$F" ]; then echo "maintenance manuelle : ACTIVE"; echo "accès admin : $(link)"
    else echo "maintenance manuelle : inactive"; fi ;;
  *) echo "usage: $0 on|off|status" >&2; exit 1 ;;
esac
