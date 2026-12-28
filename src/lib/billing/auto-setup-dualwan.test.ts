import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { autoSetupPriceFcfa, dualWanPaidFor } from "./auto-setup-gate-config";
import { STARLINK_PAIRS } from "@/lib/mikrotik/dualwan-defaults";

const PRIX = { mobileMoneyFcfa: 15000, simpleFcfa: 12000, dualWanFcfa: 25000 };

describe("prix des offres de l'auto-setup", () => {
  it("l'offre donne le socle, l'option dual WAN s'y ajoute", () => {
    assert.equal(autoSetupPriceFcfa(PRIX, "mobile_money"), 15000);
    assert.equal(autoSetupPriceFcfa(PRIX, "simple"), 12000);
    assert.equal(autoSetupPriceFcfa(PRIX, "mobile_money", true), 40000);
    assert.equal(autoSetupPriceFcfa(PRIX, "simple", true), 37000);
    assert.equal(autoSetupPriceFcfa({ ...PRIX, simpleFcfa: 9000 }, "simple"), 9000);
  });

  it("l'option se lit sur la demande, quel que soit le montant ou le prix du jour", () => {
    assert.equal(dualWanPaidFor({ dualWan: false, amountFcfa: 90000, supportsContainers: true }), false);
    assert.equal(dualWanPaidFor({ dualWan: true, amountFcfa: 1000, supportsContainers: true }), true);
  });

  it("les demandes d'avant les offres restent jugées aux tarifs de l'époque", () => {
    assert.equal(dualWanPaidFor({ dualWan: null, amountFcfa: 15000, supportsContainers: true }), false);
    assert.equal(dualWanPaidFor({ dualWan: null, amountFcfa: 40000, supportsContainers: true }), true);
    assert.equal(dualWanPaidFor({ dualWan: null, amountFcfa: 35000, supportsContainers: false }), true);
    assert.equal(dualWanPaidFor({ dualWan: null, amountFcfa: 35000, supportsContainers: true }), false);
  });

  it("aucun chemin de paiement ne prend le prix du navigateur", () => {
    const src = readFileSync(new URL("./auto-setup-authorization-actions.ts", import.meta.url), "utf8");
    assert.equal(src.match(/const chosen = await readOffer\(formData\);/g)?.length, 3);
    assert.match(src, /if \(Number\(formData\.get\("shownFcfa"\)\) !== priceFcfa\)/);
  });
});

describe("appairages Starlink", () => {
  it("les quatre couples proposés existent dans le workflow n8n", () => {
    // La plateforme ne fait qu'envoyer un `cas` : s'il n'est pas dans le
    // tableau CAS du nœud « Valider la demande », n8n refuse la demande et
    // l'admin paie une option qui ne s'installe jamais.
    const wf = JSON.parse(
      readFileSync(new URL("../../../docs/n8n/dualwan-workflow.json", import.meta.url), "utf8"),
    ) as { nodes: { name: string; parameters: { jsCode?: string } }[] };
    const code = wf.nodes.find((n) => n.name === "Valider la demande")?.parameters.jsCode ?? "";
    assert.equal(STARLINK_PAIRS.length, 4);
    for (const p of STARLINK_PAIRS) {
      assert.match(code, new RegExp(`\\b${p.cas}:`), `${p.cas} absent du workflow n8n`);
    }
    // Le Mini en premier est bien le couple inversé (1:3), pas un doublon.
    assert.equal(STARLINK_PAIRS.find((p) => p.cas === "cas4")?.ratio, "1:3");
    assert.equal(STARLINK_PAIRS.find((p) => p.cas === "cas1")?.ratio, "3:1");
  });
});

describe("garde du moteur n8n", () => {
  it("la sonde juge sur la réponse HTTP, et ne touche jamais un routeur", () => {
    const src = readFileSync(new URL("../mikrotik/dualwan-actions.ts", import.meta.url), "utf8");
    // Demande volontairement incomplète : elle est rejetée par la validation
    // n8n avant le moindre SSH. Si elle portait un routeur réel, une sonde
    // pourrait reconfigurer une installation.
    assert.match(src, /router_id: "slh-preflight"/);
    assert.ok(!/router_pass/.test(src.slice(src.indexOf("dualWanEngineReady"), src.indexOf("export async function startDualWan"))));
    // 2xx = le moteur a pris la demande. Un 500 (quota épuisé) doit fermer
    // l'option, pas la laisser payer dans le vide.
    assert.match(src, /sonde = \{ at: Date\.now\(\), ready: res\.ok/);
  });
});
