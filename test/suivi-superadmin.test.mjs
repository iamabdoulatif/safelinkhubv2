import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("le superadmin suit l'opération lancée sur le routeur d'un autre compte ; les autres restent limités au leur", async () => {
  const src = await readFile(new URL("../src/lib/mikrotik/backup-actions.ts", import.meta.url), "utf8");
  const bloc = src.slice(src.indexOf("export async function getRestoreJob"), src.indexOf("export async function scanTargetForRestore"));
  assert.match(bloc, /isSuperAdmin\(session\.role\)\s*\?\s*\[\]\s*:\s*\[eq\(routerRestoreJobs\.orgId, session\.orgId\), await backupScope\(/);
});

test("diagnostic : une réponse perdue s'affiche dans le panneau, sans faire tomber la page", async () => {
  const src = await readFile(new URL("../src/app/admin/router/[id]/AuditPanel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /await runRouterAudit\(/);
  assert.match(src, /runRouterAudit\(routerId\)\.catch\(/);
});
