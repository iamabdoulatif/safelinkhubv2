import assert from "node:assert/strict";
import { test } from "node:test";
import { chercherInternet, epurer, lireRecherche, versionsRouterOS } from "./internet";

test("rien de personnel ne part sur internet, la question technique reste", () => {
  assert.equal(
    epurer("HSPT-ADJA 10.200.5.1/19 4C:5E:0C:11:22:33 client a.b@mail.ci +225 07 01 02 03 04 erreur container 7.24.4", ["HSPT-ADJA", "Cocody"]),
    "client erreur container 7.24.4",
  );
  assert.equal(epurer("RB4011 RouterOS 7.25 changelog 2026 météo Cocody", ["Cocody"]), "RB4011 RouterOS 7.25 changelog 2026 météo Cocody");
});

test("réponse : texte recollé, sources uniques, jamais un lien qui n'est pas une page web", () => {
  const ref = (url: string, title = "T") => ({ type: "tool_reference", tool: "web_search", title, url });
  assert.deepEqual(
    lireRecherche({
      outputs: [
        { type: "tool.execution", name: "web_search" },
        { type: "message.output", content: [{ type: "text", text: "La 7.25 est sortie" }, ref("https://mikrotik.com/a"), ref("https://mikrotik.com/a"), ref("javascript:alert(1)"), ref("https://x.ci/b", ""), { type: "text", text: "." }] },
      ],
    }),
    { texte: "La 7.25 est sortie.", sources: [{ titre: "T", url: "https://mikrotik.com/a" }, { titre: "x.ci", url: "https://x.ci/b" }] },
  );
  assert.deepEqual(lireRecherche(null), { texte: "", sources: [] });
});

test("la requête : conversation sans agent, rien de gardé, aucune de nos fonctions ; un refus est une erreur", async () => {
  const vrai = globalThis.fetch;
  const envois: { url: string; corps: Record<string, unknown> }[] = [];
  let statut = 200;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    envois.push({ url, corps: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ outputs: [{ type: "message.output", content: "Oui." }] }), { status: statut });
  }) as typeof fetch;
  try {
    assert.deepEqual(await chercherInternet("q"), { texte: "Oui.", sources: [] });
    assert.equal(envois[0].url, "https://api.mistral.ai/v1/conversations");
    assert.deepEqual([envois[0].corps.tools, envois[0].corps.store, envois[0].corps.inputs], [[{ type: "web_search" }], false, "q"]);
    statut = 402;
    await assert.rejects(chercherInternet("q"), /402/);
  } finally {
    globalThis.fetch = vrai;
  }
});

test("versions RouterOS : stable et long-term distinctes ; serveur muet ou illisible, rien d'inventé", async () => {
  const vrai = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string) => new Response(url.endsWith("stable") ? "7.25.3 1796645366" : "7.24.8 1796642033")) as typeof fetch;
    assert.match(await versionsRouterOS(), /stable = 7\.25\.3 \(2026-12-\d\d\) ; long-term = 7\.24\.8/);
    globalThis.fetch = (async () => new Response("<html>")) as typeof fetch;
    assert.equal(await versionsRouterOS(), "");
    globalThis.fetch = (async () => { throw new Error("coupé"); }) as typeof fetch;
    assert.equal(await versionsRouterOS(), "");
  } finally {
    globalThis.fetch = vrai;
  }
});
