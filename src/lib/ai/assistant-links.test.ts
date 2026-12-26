import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAssistantBlocks, tokenizeAssistantInline, tokenizeAssistantText } from "./assistant-links";

const liens = (t: string) =>
  tokenizeAssistantText(t).filter((j) => j.kind === "link").map((j) => j.value);

describe("liens de l'assistant", () => {
  it("rend cliquables les pages du site, avec ou sans préfixe de langue", () => {
    assert.deepEqual(liens("Voyez /vpn et /en/services."), ["/vpn", "/en/services"]);
    assert.deepEqual(liens("Rendez-vous sur https://safelinkhub.io/contact."), [
      "https://safelinkhub.io/contact",
    ]);
  });

  it("laisse en TEXTE ce qui sortirait du domaine", () => {
    // Un modèle peut écrire n'importe quelle adresse, y compris soufflée par le
    // visiteur : aucune ne doit devenir un lien cliquable dans notre page.
    assert.deepEqual(liens("Allez sur https://evil.example/steal maintenant"), []);
    assert.deepEqual(liens("javascript:alert(1) et //evil.example"), []);
    assert.deepEqual(liens("https://evil.example/vpn et https://evil.example//admin"), []);
  });

  it("ne prend pas une commande RouterOS pour une page", () => {
    assert.deepEqual(liens("Tapez /ip/hotspot/user/print puis /system/reboot, /admins ou /service"), []);
    assert.deepEqual(liens("Voir (/admin/router/backups) ou /en."), ["/admin/router/backups", "/en"]);
  });

  it("ne mange pas la ponctuation de fin de phrase", () => {
    const jetons = tokenizeAssistantText("Tarifs sur /vpn, puis /contact.");
    assert.deepEqual(liens("Tarifs sur /vpn, puis /contact."), ["/vpn", "/contact"]);
    // La virgule et le point restent affichés.
    assert.equal(jetons.map((j) => j.value).join(""), "Tarifs sur /vpn, puis /contact.");
  });

  it("restitue le texte à l'identique", () => {
    const texte = "Bonjour ! Créez un compte sur /auth/register (gratuit).";
    assert.equal(
      tokenizeAssistantText(texte).map((j) => j.value).join(""),
      texte,
    );
  });
});

describe("mise en forme des réponses", () => {
  it("fait une seule liste d'étapes séparées par des lignes vides", () => {
    assert.deepEqual(parseAssistantBlocks("Vérifiez :\n1. L'alimentation.\n\n2. La box.\n   - voyant vert\n3. Le câble.\n\nFini."), [
      { kind: "p", text: "Vérifiez :" },
      { kind: "ol", start: 1, items: ["L'alimentation.", "La box.\n• voyant vert", "Le câble."] },
      { kind: "p", text: "Fini." },
    ]);
  });

  it("n'affiche ni dièse, ni filet, ni barre de tableau", () => {
    assert.deepEqual(parseAssistantBlocks("## État\n---\n| Routeur | État |\n|---|---|\n| LYCEE | en ligne |\n* un\n- deux"), [
      { kind: "title", text: "État" },
      { kind: "p", text: "Routeur · État\nLYCEE · en ligne" },
      { kind: "ul", items: ["un", "deux"] },
    ]);
  });

  it("garde un texte ordinaire tel quel", () => {
    assert.deepEqual(parseAssistantBlocks("Tarif : 500 - 1000 F\n12 routeurs en ligne"), [
      { kind: "p", text: "Tarif : 500 - 1000 F\n12 routeurs en ligne" },
    ]);
  });

  it("rend le gras et les liens nommés, sans laisser sortir du domaine", () => {
    assert.deepEqual(tokenizeAssistantInline("**HSPT** : [Routeurs](/admin/router) ou [ici](https://evil.example/x)"), [
      { kind: "text", value: "HSPT", style: "bold" },
      { kind: "text", value: " : " },
      { kind: "link", value: "Routeurs", href: "/admin/router" },
      { kind: "text", value: " ou " },
      { kind: "text", value: "ici" },
    ]);
    assert.equal(tokenizeAssistantInline("[x](javascript:alert)").some((j) => j.kind === "link"), false);
  });
});

describe("destinations publiques", () => {
  it("normalise les hôtes exacts et les chemins publics avant affichage", async () => {
    const { officialDestinations } = await import("./assistant-links");
    for (const host of ["", "safelinkhub.com", "www.safelinkhub.io", "https://safelinkhub.com", "http://SafeLinkHub.IO", "//safelinkhub.com"]) {
      for (const path of ["/services", "/en/services", "/auth/register"]) {
        const target = "https://safelinkhub.io" + path;
        const fixed = officialDestinations("Voir (" + host + path + ").");
        assert.equal(fixed, "Voir (" + target + ").");
        assert.deepEqual(liens(fixed), [target]);
        assert.equal(officialDestinations(fixed), fixed);
      }
    }
  });

  it("ne transforme pas un autre hôte ou une destination ambiguë en lien officiel", async () => {
    const { officialDestinations } = await import("./assistant-links");
    for (const raw of ["https://safelinkhub.io.example.invalid/services", "https://safelinkhub.io@other.invalid/auth/register",
      "https://safelinkhub.io:9000/services", "prefixsafelinkhub.com/services", "https://other.invalid/services",
      "safelinkhub.com/auth/register?next=elsewhere", "safelinkhub.com/unknown", "a@safelinkhub.com"]) {
      assert.equal(officialDestinations(raw), raw);
      assert.deepEqual(liens(raw), []);
      assert.ok(!tokenizeAssistantInline("[ici](" + raw + ")").some(j => j.kind === "link"));
    }
  });

  it("conserve les accents et filtre même les domaines découpés octet par octet", async () => {
    const { officialStream } = await import("./assistant-links");
    const stream = new ReadableStream<Uint8Array>({ start(c) {
      for (const b of new TextEncoder().encode("Créez un compte sur safelinkhub.com/auth/register. See /en/services")) c.enqueue(Uint8Array.of(b));
      c.close();
    } });
    assert.equal(await new Response(officialStream(stream)).text(), "Créez un compte sur https://safelinkhub.io/auth/register. See https://safelinkhub.io/en/services");
  });
});
