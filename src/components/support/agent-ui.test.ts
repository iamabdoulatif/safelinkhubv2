import assert from "node:assert/strict";
import { test } from "node:test";
import { PAROLE_MAX_CHARS } from "@/lib/ai/parole";
import { ROUTER_FIXES, type RouterFixKind } from "@/lib/mikrotik/router-fixes";
import { accord, annonceCorrectif, annoncer, blocs, contient, etapeAgent, guetteur, guetteurGestes, langueDe, phraseAccord, verbeDe, sePresenter, phrases, type Verbe, malEntendu, ordreVue, ordreArret, ordreCoupant, ordreRedemarrage } from "./agent-ui";
import { AGENT_UI } from "./support-chat-ui";

test("la réponse lue à voix haute ne contient ni Markdown ni adresse, et garde IP et versions entières", () => {
  assert.deepEqual(
    phrases("**Constaté** : le routeur 10.0.0.1 est en 7.24.4. Ouvrez /admin/router/abc-12 !\n\n- `hs1` relancé\n---\nVoir https://safelinkhub.io/admin?x=1", "la page indiquée"),
    ["Constaté :", "le routeur 10.0.0.1 est en 7.24.4.", "Ouvrez la page indiquée !", "hs1 relancé", "Voir la page indiquée"],
  );
  assert.deepEqual(phrases("  \n", "x"), []);
  assert.deepEqual(phrases("Total : 12 500 F CFA.", "x"), ["Total :", "12 500 francs CFA."]);
});

test("une étape inconnue de l'écran reste lisible", () => {
  assert.equal(etapeAgent("fr", "observer_routeur", "GARE"), "Je lis le routeur en direct · GARE");
  assert.equal(etapeAgent("en", "outil_nouveau"), "Thinking");
});

test("prises de parole : la première phrase part seule, aucune ne dépasse la limite du serveur", () => {
  assert.deepEqual(blocs(["Bonjour.", "Un.", "Deux."]), ["Bonjour.", "Un. Deux."]);
  const longue = "mot ".repeat(300).trim();
  const lus = blocs(["Début.", longue, "x".repeat(900)]);
  assert.ok(lus.every((b) => b.length > 0 && b.length <= PAROLE_MAX_CHARS));
  assert.equal(lus.join(" ").replace(/\s/g, ""), `Début.${longue}${"x".repeat(900)}`.replace(/\s/g, ""));
});

/** Niveaux du micro, un tous les 50 ms : rend le premier verdict définitif et l'instant où il tombe. */
function ecouter(niveaux: number[]) {
  const entendre = guetteur();
  for (let i = 0; i < niveaux.length; i++) {
    const vu = entendre(niveaux[i]);
    if (vu === "fini" || vu === "personne") return { vu, ms: (i + 1) * 50 };
  }
  return { vu: "encore", ms: niveaux.length * 50 };
}
const pendant = (ms: number, niveau: number | ((i: number) => number)) =>
  Array.from({ length: ms / 50 }, (_, i) => (typeof niveau === "number" ? niveau : niveau(i)));
/** Une voix : des syllabes fortes, un creux de temps en temps. */
const voix = (ms: number, fort = 0.12, creux = 0.004) => pendant(ms, (i) => (i % 6 === 5 ? creux : fort));

test("mains libres : la question part quand on se tait, pas pendant une hésitation", () => {
  const phrase = [...pendant(500, 0.004), ...voix(2000), ...pendant(900, 0.004), ...voix(1000), ...pendant(3000, 0.004)];
  const { vu, ms } = ecouter(phrase);
  assert.equal(vu, "fini");
  assert.ok(ms > 4400 && ms < 6200, `${ms}`);
});

test("mains libres : silence, ventilateur ou porte qui claque ne sont pas une question", () => {
  assert.deepEqual(ecouter(pendant(20_000, 0.003)), { vu: "personne", ms: 12_000 });
  assert.equal(ecouter(pendant(20_000, 0.018)).vu, "personne");
  assert.equal(ecouter([...pendant(2000, 0.003), ...pendant(100, 0.4), ...pendant(18_000, 0.003)]).vu, "personne");
  // Voix au-dessus d'un ventilateur : entendue, et sa fin aussi.
  assert.equal(ecouter([...pendant(1000, 0.018), ...voix(1500, 0.15, 0.018), ...pendant(3000, 0.018)]).vu, "fini");
});

test("accord parlé : la phrase demandée passe, avec ses politesses et le nom du routeur", () => {
  for (const dit of ["Oui, applique.", "oui applique", "Oui, appliquez le correctif.", "Applique, oui !", "Oui, applique-le sur HSPT ADJA, merci.", "Yes, apply it."])
    assert.ok(accord(dit, "applique", "HSPT-ADJA"), dit);
  assert.ok(accord("Oui, lancez l'auto-setup maintenant.", "lance"));
  for (const verbe of ["applique", "redemarre", "lance", "continue", "enregistre", "genere", "commence", "connecte"] as Verbe[])
    for (const locale of ["fr", "en"] as const) assert.ok(accord(phraseAccord(locale, verbe), verbe), `${locale} ${verbe}`);
});

test("redémarrer : la phrase demandée passe ; un constat, une autre zone ou « applique » ne lancent rien", () => {
  for (const dit of ["Oui, redémarre.", "Redémarre, oui !", "Oui, redémarrez le routeur Gbêkê maintenant.", "Oui, redémarrer.", "Yes, restart it.", "Oui Noura, redémarre s'il te plaît."])
    assert.ok(accord(dit, "redemarre", "GBÊKÊ"), dit);
  for (const dit of ["Redémarre.", "Oui.", "Oui, applique.", "Oui, le routeur redémarre.", "Oui, il redémarre.", "Oui, Gbêkê redémarre.", "Oui, redémarre GARE.", "Oui, redémarre ce soir.", "Oui, ne redémarre pas.", "Oui, redémarre ?"])
    assert.ok(!accord(dit, "redemarre", "GBÊKÊ"), dit);
});

test("accord parlé : un « ok », un bruit, un refus, une question ou un autre routeur ne déclenchent rien", () => {
  for (const dit of [
    "", "Ok.", "Oui.", "D'accord.", "Applique.", "Ok applique", "Merci.", "Sous-titres réalisés par la communauté.",
    "Oui, n'applique pas.", "Non, applique pas, oui.", "Oui, applique ?", "Oui, mais applique-le ce soir.", "Oui, attends avant d'appliquer.",
    "Oui, applique sur GARE.", "Est-ce que oui, applique suffit", "Oui, lance.", "Oui, c'est appliqué.", "Yes, don't apply it.",
  ])
    assert.ok(!accord(dit, "applique", "HSPT-ADJA"), dit);
});

test("l'annonce nomme l'action, le routeur et la coupure, et ne finit jamais par la phrase d'accord", () => {
  for (const locale of ["fr", "en"] as const)
    for (const correctif of Object.keys(ROUTER_FIXES) as RouterFixKind[]) {
      const annonce = annonceCorrectif(locale, { type: "correctif", routerId: "r1", routeur: "GARE", correctif });
      for (const attendu of [ROUTER_FIXES[correctif].label, "GARE", ROUTER_FIXES[correctif].effet, phraseAccord(locale, verbeDe(correctif))]) assert.ok(annonce.includes(attendu));
      // Un micro rouvert trop tôt n'entend que la fin de l'annonce : aucune fin n'est un accord.
      const dits = annonce.split(" ");
      for (let i = 0; i < dits.length; i++) assert.ok(!accord(dits.slice(i).join(" "), verbeDe(correctif), "GARE"), dits.slice(i).join(" "));
    }
  assert.ok(contient(annoncer("fr", "Lancer.", "lance"), "Oui lance"));
  assert.ok(!contient("Oui, lancement prévu.", "oui, lance"));
});

test("gestes : tenu une seconde, une seule fois ; une main qui passe ou un doute ne valent rien", () => {
  const jouer = (suite: [string | undefined, number, number][]) => {
    const voir = guetteurGestes();
    return suite.flatMap(([nom, score, ms]) => voir(nom, score, ms) ?? []);
  };
  const tenir = (nom: string, de: number, a: number, score = 0.9) => Array.from({ length: (a - de) / 100 }, (_, i) => [nom, score, de + i * 100] as [string, number, number]);
  assert.deepEqual(jouer(tenir("Thumb_Up", 0, 5000)), ["pouce"]);
  assert.deepEqual(jouer(tenir("Thumb_Up", 0, 800)), []);
  assert.deepEqual(jouer(tenir("Thumb_Up", 0, 5000, 0.5)), []);
  assert.deepEqual(jouer(tenir("Open_Palm", 0, 5000, 0.5)), ["main"]);
  assert.deepEqual(jouer([...tenir("Thumb_Up", 0, 600), [undefined, 0, 600], ...tenir("Thumb_Up", 700, 1300)]), []);
  assert.deepEqual(jouer(tenir("Thumb_Down", 0, 3000)), []);
  assert.deepEqual(jouer([...tenir("Thumb_Up", 0, 1500), ...tenir("Open_Palm", 1500, 3000), ...tenir("Thumb_Up", 3000, 4500)]), ["pouce", "main", "pouce"]);
});

test("présentation : une seule salutation, prénom gardé, puis l'état du parc", () => {
  assert.equal(sePresenter("Bonjour Aboulatif ! Vos 3 routeurs sont en ligne.", "Je suis Noura."), "Bonjour Aboulatif ! Je suis Noura. Vos 3 routeurs sont en ligne.");
  assert.equal(sePresenter("Good morning! Your router is online.", "I'm Noura."), "Good morning! I'm Noura. Your router is online.");
});

test("une réponse reprise en anglais est lue par la voix anglaise", () => {
  assert.equal(langueDe("Your router is online and the portal works.", "fr"), "en");
  assert.equal(langueDe("Votre routeur est en ligne et le portail marche.", "en"), "fr");
  assert.equal(langueDe("RouterOS 7.25.3", "fr"), "fr");
});

test("ordre de se taire ou de s'arrêter : compris dans toutes ses tournures, jamais confondu avec une panne", () => {
  for (const t of ["Stop.", "Stop, Noura !", "stop stop stop", "Tais-toi, s'il te plaît.", "Arrête de parler", "Chut", "Ça suffit, Noura", "Stop talking"]) assert.equal(ordreArret(t), "silence", t);
  for (const t of [
    "Arrêtons la discussion pour ici aujourd'hui, Noura.",
    "Stoppons la discussion ici, Noura.",
    "Arrêtons notre conversion ici pour aujourd'hui.",
    "Arrêtons notre conversation ici pour aujourd'hui",
    "On s'arrête là, merci",
    "Bon, on va terminer ici pour ce soir",
    "Au revoir Noura, à demain",
    "C'est tout pour aujourd'hui, merci.",
    "Let's stop here for today",
  ]) assert.equal(ordreArret(t), "fin", t);
  for (const t of ["Arrête le routeur GARE", "Stop le hotspot", "Coupe la connexion", "Arrête la vente", "Pourquoi ça s'arrête là ?", "Merci Noura", "Le Wi-Fi s'arrête ici chaque soir", "oui, applique", "Oui", "Coupe le Wi-Fi ici"]) assert.equal(ordreArret(t), null, t);
  assert.equal(ordreCoupant("Votre routeur est en ligne depuis ce matin. Stop, Noura."), "silence");
  assert.equal(ordreCoupant("Votre routeur est en ligne depuis ce matin."), null);
});

test("« regarde ça » ouvre la caméra ; une phrase ordinaire reste une question", () => {
  for (const t of ["Regarde ça", "Noura, regarde ici s'il te plaît.", "Ouvre la caméra", "Ouvre la caméra et regarde", "Regarde avec ma caméra", "Look through my camera", "Look at this"]) assert.equal(ordreVue(t), "ouvrir", t);
  for (const t of ["Ferme la caméra", "Éteins la caméra, merci", "Turn off the camera"]) assert.equal(ordreVue(t), "fermer", t);
  for (const t of ["Regarde", "Regarde le routeur GARE", "Tu peux ouvrir la caméra ?", "La caméra de la zone est coupée", "Ferme la vente", "Regarde ça et redémarre GARE"]) assert.equal(ordreVue(t), null, t);
  for (const { suggestions } of Object.values(AGENT_UI)) assert.equal(ordreVue(suggestions[suggestions.length - 1]), "ouvrir");
});

test("mal entendu : bruit et hésitation se font répéter, une réponse courte non", () => {
  for (const t of ["Euh…", "Hum, euh", "...", "Sous-titres réalisés par la communauté d'Amara.org", "la la la la la la"]) assert.ok(malEntendu(t), t);
  for (const t of ["Oui", "Non", "GARE", "Yako", "100", "Du garba"]) assert.ok(!malEntendu(t), t);
});

test("veille : l'écho de Noura ne la coupe pas, un « stop » bref oui", () => {
  const veille = () => guetteur({ attente: Infinity, plancher: 0.025 });
  const echo = veille();
  assert.ok(voix(20_000, 0.015).every((n) => echo(n) === "attend"));
  const stop = veille();
  assert.ok([...pendant(2000, 0.004), ...voix(400)].map((n) => stop(n)).includes("parle"));
});

test("voix FR et EN sans lecture brute des destinations publiques", () => {
  for (const label of ["la page indiquée", "the page shown"]) {
    for (const host of ["", "safelinkhub.com", "safelinkhub.io", "https://safelinkhub.com", "HTTP://WWW.SAFELINKHUB.IO", "SafeLinkHub point com", "SafeLinkHub dot io"]) {
      for (const path of ["/services", "/auth/register", "/en/services"]) {
        assert.deepEqual(phrases(host + path, label), [label]);
      }
    }
    assert.deepEqual(phrases("[Services](https://safelinkhub.com/services)", label), ["Services"]);
  }
});

test("filtrer un lien laisse au moins une prise de parole et garde le texte autour", () => {
  for (const [label, before, after] of [
    ["la page indiquée", "Rendez-vous sur", "pour commencer"],
    ["the page shown", "Go to", "to get started"],
  ]) {
    for (const url of ["safelinkhub.com/services", "https://safelinkhub.io/auth/register", "/en/services"]) {
      assert.deepEqual(blocs(phrases(url, label)), [label]);
      const speech = blocs(phrases([before, url, after].join(" "), label));
      assert.deepEqual(speech, [[before, label, after].join(" ")]);
    }
  }
});

test("redémarrer à la voix : l'ordre qui nomme le routeur suffit, sans « oui » ensuite", () => {
  for (const dit of ["Redémarre Gbêkê.", "Noura, redémarre le routeur Gbêkê s'il te plaît.", "Peux-tu redémarrer Gbêkê ?", "Redémarre HSPT Gbêkê maintenant.", "Je veux que tu redémarres Gbêkê.", "Restart Gbeke please."])
    assert.ok(ordreRedemarrage(dit, "HSPT-GBÊKÊ"), dit);
  assert.ok(ordreRedemarrage("Redémarre le routeur.", "GARE", { seul: true }));
  assert.ok(ordreRedemarrage("Gare.", "GARE", { avant: "Redémarre le routeur." }), "réponse à « lequel ? »");
});

test("redémarrer à la voix : le moindre doute garde la confirmation", () => {
  for (const dit of [
    "Redémarre le routeur.", "Redémarre MIRADOR.", "Ne redémarre pas Gbêkê.", "Redémarre Gbêkê ce soir.", "Redémarre Gbêkê si la mémoire est pleine.", "Gbêkê redémarre tout seul.",
    "Est-ce que je dois redémarrer Gbêkê ?", "Le routeur Gbêkê a redémarré.", "Redémarre Gbêkê ?", "J'ai redémarré Gbêkê.", "Redémarre MikHmon sur Gbêkê.", "Redémarre Gbêkê et Gare.", "Réinitialise Gbêkê.", "Non, redémarre pas Gbêkê.", "",
  ])
    assert.ok(!ordreRedemarrage(dit, "HSPT-GBÊKÊ"), dit);
  assert.ok(!ordreRedemarrage("Redémarre MIRADOR.", "GARE", { seul: true }), "un autre nom, même avec un seul routeur");
  assert.ok(!ordreRedemarrage("Redémarre HSPT GARE.", "HSPT-GARE-2"), "nom incomplet : deux zones se ressemblent");
  assert.ok(!ordreRedemarrage("Gare est en panne.", "GARE", { avant: "Redémarre le routeur." }));
  assert.ok(!ordreRedemarrage("Gare.", "GARE", { avant: "Montre-moi les revenus." }));
});

test("un correctif demande l'appui à l'écran en plus de l'accord, pas un redémarrage", () => {
  assert.match(annonceCorrectif("fr", { type: "correctif", routerId: "r", routeur: "GARE", correctif: "tickets-expires" }), /puis touchez « Confirmer »/);
  assert.doesNotMatch(annonceCorrectif("fr", { type: "correctif", routerId: "r", routeur: "GARE", correctif: "redemarrage" }), /« Confirmer »/);
});
