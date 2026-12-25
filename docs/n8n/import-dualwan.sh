#!/usr/bin/env bash
# Pose le workflow dual WAN et ses deux credentials dans le n8n du serveur.
# Usage, sur le VPS : import-dualwan.sh dualwan-workflow.json
# Rejouable : mêmes identifiants, donc mise à jour et non doublon. Les autres
# workflows ne sont pas modifiés ; n8n redémarre à la fin (~20 s).
# Retour arrière : docker exec slh-n8n n8n unpublish:workflow --id=slhdualwan0000001
#                  puis docker restart slh-n8n
set -euo pipefail
umask 077
WF=${1:?fichier dualwan-workflow.json attendu}
N8N=${N8N_CONTAINER:-slh-n8n}
# Lu là où il vit déjà, jamais affiché ni gardé sur disque.
TOKEN=${N8N_INTERNAL_TOKEN:-$(docker exec slh-app printenv N8N_INTERNAL_TOKEN)}
[ -n "$TOKEN" ] || { echo "N8N_INTERNAL_TOKEN introuvable" >&2; exit 1; }

trap 'docker exec -u root "$N8N" rm -f /tmp/slh-creds.json /tmp/slh-wf.json' EXIT

# Les 4 champs SSH sont des expressions : aucun mot de passe de routeur en dur.
docker exec -i "$N8N" sh -c 'umask 077; cat > /tmp/slh-creds.json' <<EOF
[{"id":"slhbearer000000001","name":"SafeLinkHub n8n (Bearer)","type":"httpHeaderAuth",
  "data":{"name":"Authorization","value":"Bearer $TOKEN"}},
 {"id":"slhsshdyn00000001","name":"Routeur SafeLinkHub (dynamique)","type":"sshPassword",
  "data":{"host":"={{ \$json.router_host }}","port":"={{ \$json.router_port }}",
          "username":"={{ \$json.router_user }}","password":"={{ \$json.router_pass }}"}}]
EOF
docker exec -i "$N8N" node -e '
  const w = JSON.parse(require("fs").readFileSync(0, "utf8"));
  w.id = "slhdualwan0000001";
  const ids = { httpHeaderAuth: "slhbearer000000001", sshPassword: "slhsshdyn00000001" };
  for (const n of w.nodes) for (const t in n.credentials ?? {}) n.credentials[t].id = ids[t];
  require("fs").writeFileSync("/tmp/slh-wf.json", JSON.stringify([w]), { mode: 0o600 });
' < "$WF"

docker exec "$N8N" n8n import:credentials --input=/tmp/slh-creds.json
docker exec "$N8N" n8n import:workflow --input=/tmp/slh-wf.json
docker exec "$N8N" n8n publish:workflow --id=slhdualwan0000001
docker restart "$N8N" >/dev/null
# Prêt = le webhook répond (403 sans jeton) ET n8n sert la version importée :
# il garde l'ancienne ~20 s après son démarrage (constaté en 2.46.6).
pret() {
  docker exec "$N8N" node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync("/home/node/.n8n/database.sqlite", { readOnly: true });
    const r = db.prepare("select w.activeVersionId a, p.publishedVersionId p from workflow_entity w join workflow_published_version p on p.workflowId = w.id where w.id = ?").get("slhdualwan0000001");
    fetch("http://127.0.0.1:5678/webhook/slh-dualwan-starlink", { method: "POST" })
      .then((x) => process.exit(x.status === 403 && r && r.a === r.p ? 0 : 1), () => process.exit(1));
  ' >/dev/null 2>&1
}
for _ in $(seq 1 60); do
  if pret; then echo "Workflow dual WAN importé et activé."; exit 0; fi
  sleep 2
done
echo "n8n ne sert pas encore le workflow : vérifiez docker logs $N8N" >&2
exit 1
