#!/usr/bin/env bash
# Pose le workflow de Noura et ses deux credentials dans le n8n du serveur.
# Usage, sur le VPS : import-noura.sh noura-workflow.json
# Rejouable : mêmes identifiants, donc mise à jour et non doublon. Les autres
# workflows ne sont pas modifiés ; n8n redémarre à la fin (~20 s).
# Retour arrière : docker exec slh-n8n n8n unpublish:workflow --id=slhnouraveille0001
#                  puis docker restart slh-n8n
set -euo pipefail
umask 077
WF=${1:?fichier noura-workflow.json attendu}
N8N=${N8N_CONTAINER:-slh-n8n}
APP=${APP_CONTAINER:-slh-app}
# Lus là où ils vivent déjà, jamais affichés ni gardés sur disque.
TOKEN=${N8N_INTERNAL_TOKEN:-$(docker exec "$APP" printenv N8N_INTERNAL_TOKEN)}
MISTRAL=${MISTRAL_API_KEY:-$(docker exec "$APP" printenv MISTRAL_API_KEY)}
[ -n "$TOKEN" ] && [ -n "$MISTRAL" ] || { echo "Jeton n8n ou clé Mistral introuvable" >&2; exit 1; }

trap 'docker exec -u root "$N8N" rm -f /tmp/slh-creds.json /tmp/slh-wf.json' EXIT
docker exec -i "$N8N" sh -c 'umask 077; cat > /tmp/slh-creds.json' <<EOF
[{"id":"slhbearer000000001","name":"SafeLinkHub n8n (Bearer)","type":"httpHeaderAuth",
  "data":{"name":"Authorization","value":"Bearer $TOKEN"}},
 {"id":"slhmistral00000001","name":"Mistral (Bearer)","type":"httpHeaderAuth",
  "data":{"name":"Authorization","value":"Bearer $MISTRAL"}}]
EOF
docker exec -i "$N8N" sh -c 'umask 077; cat > /tmp/slh-wf.json' < "$WF"

docker exec "$N8N" n8n import:credentials --input=/tmp/slh-creds.json
docker exec "$N8N" n8n import:workflow --input=/tmp/slh-wf.json
docker exec "$N8N" n8n publish:workflow --id=slhnouraveille0001
docker restart "$N8N" >/dev/null
for _ in $(seq 1 30); do
  if docker exec "$N8N" node -e 'fetch("http://127.0.0.1:5678/healthz").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' 2>/dev/null; then
    echo "Workflow de Noura importé et activé."
    exit 0
  fi
  sleep 2
done
echo "n8n ne répond pas : vérifiez docker logs $N8N" >&2
exit 1
