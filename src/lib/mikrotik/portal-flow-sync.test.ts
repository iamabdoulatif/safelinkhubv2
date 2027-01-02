import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { PORTAL_FLOW_VERSION } from "./portal-flow-sync";

/**
 * Self-heal du flux de paiement du portail : re-pousse login.html (bouton
 * « Payer », sans code SMS) UNE fois par routeur, au fil des synchros. Ce qui
 * doit tenir pour ne pas abîmer le parc en service :
 *   • idempotent (une passe par routeur et par version) ;
 *   • marqué SEULEMENT si la re-pose a réussi (sinon reprise auto) ;
 *   • borné par fenêtre de 10 min (pas de pic de connexions au relais) ;
 *   • réutilise l'installation éprouvée, sans second chemin d'écriture ;
 *   • branché dans la synchro, en non-fatal.
 */
const lire = (chemin: string) => readFile(new URL(chemin, import.meta.url), "utf8");

describe("self-heal du flux de paiement du portail", () => {
  it("a une version non vide (le levier de re-soin du parc)", () => {
    assert.ok(typeof PORTAL_FLOW_VERSION === "string" && PORTAL_FLOW_VERSION.length > 0);
  });

  it("est idempotent : sort si déjà à la version courante", async () => {
    const src = await lire("./portal-flow-sync.ts");
    assert.match(src, /router\.flow === PORTAL_FLOW_VERSION\) return/);
  });

  it("ne marque QUE sur succès de la re-pose", async () => {
    const src = await lire("./portal-flow-sync.ts");
    // Le tampon suit immédiatement le test de succès de installTemplateForOrg.
    assert.match(src, /if \(!\("error" in res\) \|\| !res\.error\) await stamp\(\)/);
  });

  it("est borné par fenêtre (anti-tempête de handshakes)", async () => {
    const src = await lire("./portal-flow-sync.ts");
    assert.match(src, /recentHeals\.length >= MAX_HEALS_PER_WINDOW\) return/);
    assert.match(src, /recentHeals\.push\(now\)/);
  });

  it("réutilise l'installation éprouvée, en import DYNAMIQUE (pas de cycle)", async () => {
    const src = await lire("./portal-flow-sync.ts");
    assert.match(src, /await import\("@\/lib\/captive-templates\/install-on-router"\)/);
    assert.match(src, /installTemplateForOrg\(routerId, verdict\.templateId, router\.orgId\)/);
    // Jamais en import statique : romprait le cycle router-sync → … → router-sync.
    assert.doesNotMatch(src, /^import .*captive-templates\/(actions|install-on-router)/m);
    assert.doesNotMatch(src, /^import .*\.\/router-sync/m);
  });

  it("sans modèle à reposer : ajoute la bulle, jamais « à jour » sans rien poser", async () => {
    const src = await lire("./portal-flow-sync.ts");
    const bloc = src.slice(src.indexOf("if (!verdict.ok) {"), src.indexOf("installTemplateForOrg(routerId"));
    assert.ok(bloc.indexOf("await graverBulle(") > 0);
    assert.ok(bloc.indexOf("await stamp(BULLE_SEULE)") > bloc.indexOf("await graverBulle("));
    // Le plafond par fenêtre s'applique aussi à ce chemin, et Noura coupée reste coupée.
    assert.ok(src.indexOf("recentHeals.push(now)") < src.indexOf("if (!verdict.ok) {"));
    assert.match(src, /if \(!verdict\.ok && !router\.noura\) return/);
  });

  it("est branché dans la synchro, en non-fatal", async () => {
    const sync = await lire("./router-sync.ts");
    assert.match(sync, /import \{ reconcilePortalFlowOnce \} from "\.\/portal-flow-sync"/);
    // Dans un try/catch (ne fait pas échouer la synchro).
    const bloc = sync.slice(sync.indexOf("await reconcilePortalFlowOnce"));
    assert.match(bloc.slice(0, 200), /catch \(err\)/);
  });
});
