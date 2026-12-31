import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { graverBulle, pageAvecBulle } from "./bulle-page";

const vars = { appUrl: "https://app.test", slug: "zone", routerId: "11111111-1111-4111-8111-111111111111" };
// Accents à cheval sur la limite des blocs de 16 384 octets.
const PAGE = `<html><body>${"é".repeat(12_000)}<form name="login"></form></BODY></html>\n`;

/** Faux routeur : lit et écrit en octets, comme RouterOS. `coupe` tronque l'écriture d'un fichier. */
function routeur(fichiers: Record<string, string>, coupe?: string) {
  const ecrits: string[] = [];
  const talk = async (mots: string[]) => {
    const v = (cle: string) => mots.find((m) => m.startsWith(cle))?.slice(cle.length) ?? "";
    switch (mots[0]) {
      case "/ip/hotspot/print": return [{ name: "hotspot1", profile: "p", disabled: "false" }];
      case "/ip/hotspot/profile/print": return [{ "html-directory": "hotspot", "html-directory-override": "zone" }];
      case "/file/print": { const n = v("?name="); return n in fichiers ? [{ name: n, size: String(Buffer.byteLength(fichiers[n])) }] : []; }
      case "/file/read": { const o = Number(v("=offset=")); return [{ data: Buffer.from(fichiers[v("=file=")]).subarray(o, o + Number(v("=chunk-size="))).toString("utf8") }]; }
      case "/file/add":
      case "/file/set": {
        const n = v("=name=") || v("=numbers="), c = v("=contents=");
        fichiers[n] = n === coupe && c.includes("slh-noura") ? c.slice(0, 100) : n === coupe && n.startsWith("slh") ? "" : c;
        ecrits.push(n);
        return [];
      }
    }
    throw new Error(`commande inattendue : ${mots[0]}`);
  };
  return { client: { talk } as never, ecrits };
}

describe("bulle Noura sur la page que sert le routeur", () => {
  it("ajoute la bulle, ne change rien d'autre et garde une copie", async () => {
    const f: Record<string, string> = { "zone/login.html": PAGE, "hotspot/login.html": "autre" };
    assert.equal(await graverBulle(routeur(f).client, vars), "ajoutee");
    assert.equal(f["slh-copie-login.html"], PAGE);
    assert.equal(f["hotspot/login.html"], "autre");
    const fin = PAGE.indexOf("</BODY>");
    assert.ok(f["zone/login.html"].startsWith(PAGE.slice(0, fin)) && f["zone/login.html"].endsWith(PAGE.slice(fin)));
    assert.match(f["zone/login.html"], /slh-noura/);
    assert.ok(f["zone/login.html"].includes('mac:"$(mac)"'));
  });

  it("n'écrit rien si la bulle est déjà là, ou sans </body>", async () => {
    for (const [page, attendu] of [["<body>slh-noura</body>", "deja-la"], ["bonjour", "sans-page"]]) {
      const r = routeur({ "zone/login.html": page });
      assert.equal(await graverBulle(r.client, vars), attendu);
      assert.deepEqual(r.ecrits, []);
    }
  });

  it("remet l'ancienne page si l'écriture est coupée", async () => {
    const f: Record<string, string> = { "zone/login.html": PAGE };
    await assert.rejects(graverBulle(routeur(f, "zone/login.html").client, vars), /ancienne page remise/);
    assert.equal(f["zone/login.html"], PAGE);
  });

  it("ne touche pas la page si la copie est ratée", async () => {
    const r = routeur({ "zone/login.html": PAGE }, "slh-copie-login.html");
    await assert.rejects(graverBulle(r.client, vars), /laissée telle quelle/);
    assert.deepEqual(r.ecrits, ["slh-copie-login.html"]);
  });

  it("garde l'adresse MAC déjà fournie par un portail SafeLinkHub", () => {
    assert.ok(!pageAvecBulle("<body><script>window.SLH_PORTAL={}</script></body>", vars)!.includes('{mac:"$(mac)"}'));
  });
});
