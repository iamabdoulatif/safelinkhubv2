// Dans slh-app via docker exec -i. Le secret reste dans le conteneur.
const http = require("node:http");

function capture(id) {
  if (!process.env.CRON_SECRET || (id !== undefined && !/^[a-f0-9-]{36}$/i.test(id))) {
    throw new Error("Secret absent ou identifiant incorrect");
  }
  return new Promise((resolve, reject) => {
    const req = http.get({
      hostname: "127.0.0.1", port: 3000,
      path: "/api/cron/router-backup" + (id ? "?routerId=" + encodeURIComponent(id) : ""),
      headers: { Authorization: "Bearer " + process.env.CRON_SECRET },
    }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { body += chunk; });
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error("HTTP " + res.statusCode));
        try { resolve(JSON.parse(body)); }
        catch { reject(new Error("Réponse de sauvegarde invalide")); }
      });
    });
    req.on("error", reject);
    req.setTimeout(90 * 60_000, () => req.destroy(new Error("Délai de sauvegarde dépassé")));
  });
}

async function run(id, request = capture) {
  if (id !== undefined) {
    if ((await request(id)).success !== true) throw new Error("Échec de la sauvegarde ciblée");
    return { captured: 1, retried: 0, failed: [] };
  }
  const { results, captured, failed } = await request();
  if (!Array.isArray(results) || results.some(r => typeof r.ok !== "boolean" || !r.id)) {
    throw new Error("Résultats de sauvegarde invalides");
  }
  const retry = results.filter(r => !r.ok);
  if (failed !== retry.length || captured !== results.length - failed) throw new Error("Bilan incohérent");
  const remaining = [];
  // Une seule reprise par échec explicite, en série pour ménager le relais.
  for (const router of retry) {
    try {
      if ((await request(router.id)).success === true) continue;
    } catch { /* signalé au service à la fin du lot */ }
    remaining.push(router.id);
  }
  return { captured: results.length - remaining.length, retried: retry.length, failed: remaining };
}

module.exports = { run };
if (require.main === module || process.argv[1] === "-") {
  run(process.argv[2]).then(summary => {
    console.log(JSON.stringify(summary));
    if (summary.failed.length) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
