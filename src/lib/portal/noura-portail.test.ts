import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { codesDuTelephone, derniersJours, jugerTicket, phraseValable, premierTelephone, retourDuClient } from "./ticket-bloque.ts";
import { commandeDuReferent, lireDemande, phraseTicketPerdu } from "./ticket-perdu.ts";
import { RETIRER_BULLE, scriptBulle } from "./bulle.ts";
import { masquer } from "./noura-portail.ts";

const MOI = "AA:AA:AA:AA:AA:AA";
const AUTRE = "BB:BB:BB:BB:BB:BB";
const horloge = { date: "2026-12-25", time: "10:00:00" };
const juger = (user: object | undefined, sessions: object[] = [], mac = MOI, h: object = horloge) =>
  jugerTicket({ user: user && { ".id": "*1", ...user }, sessions: sessions as never, horloge: h as never, mac });

test("ticket épinglé à un ancien téléphone : à libérer", () => {
  assert.deepEqual(juger({ "mac-address": AUTRE }), { etat: "a_liberer", id: "*1", delierMac: true, sessions: [] });
  assert.equal(juger({ "mac-address": MOI.toLowerCase() }).etat, "valide");
  assert.equal(juger({ "mac-address": "00:00:00:00:00:00" }).etat, "valide");
});

test("un téléphone qui navigue garde sa place ; une session qui traîne est fermée", () => {
  const session = (idle: string, mac = AUTRE) => [{ ".id": "*9", "mac-address": mac, "idle-time": idle }];
  assert.equal(juger({ "mac-address": AUTRE }, session("12s")).etat, "occupe");
  assert.equal(juger({ "mac-address": AUTRE }, session("340ms")).etat, "occupe");
  assert.equal(juger({}, [{ ".id": "*9", "mac-address": AUTRE }]).etat, "occupe");
  assert.deepEqual(juger({}, session("7m3s")), { etat: "a_liberer", id: "*1", delierMac: false, sessions: ["*9"] });
  assert.equal(juger({}, session("1s", MOI)).etat, "deja_connecte");
  // Forfait à trois appareils : un autre connecté ne bloque personne.
  assert.equal(jugerTicket({ user: { ".id": "*1" }, sessions: session("1s"), horloge, mac: MOI, partage: 3 }).etat, "valide");
  assert.equal(jugerTicket({ user: { ".id": "*1" }, sessions: session("1s"), horloge, mac: MOI, partage: 0 }).etat, "valide");
  // MAC du client inconnue : jamais prise pour « le même appareil ».
  assert.equal(juger({}, session("1s", ""), "").etat, "occupe");
});

test("terminé, épuisé, désactivé, inconnu : on n'y touche pas", () => {
  assert.equal(juger(undefined).etat, "inconnu");
  assert.equal(juger({ disabled: "true", "mac-address": AUTRE }).etat, "desactive");
  assert.equal(juger({ comment: "dec/25/2026 09:59:59", "mac-address": AUTRE }).etat, "termine");
  assert.equal(juger({ comment: "2026-12-25 09:59:59", "mac-address": AUTRE }).etat, "termine");
  assert.equal(juger({ comment: "dec/25/2026 10:00:01", "mac-address": AUTRE }).etat, "a_liberer");
  // Routeur en 7.8 : horloge à l'ancien format.
  assert.equal(juger({ comment: "dec/24/2026 09:00:00" }, [], MOI, { date: "dec/25/2026", time: "10:00:00" }).etat, "termine");
  assert.equal(juger({ comment: "vc-123-12.25.26-", "mac-address": AUTRE }).etat, "a_liberer");
  assert.equal(juger({ "limit-uptime": "1h", uptime: "1h" }).etat, "epuise");
  assert.equal(juger({ "limit-uptime": "1d", uptime: "3h2m" }).etat, "valide");
  assert.equal(juger({ "limit-bytes-total": "100", "bytes-in": "60", "bytes-out": "40" }).etat, "epuise");
});

test("ni code ni numéro ne partent au modèle, les prix restent", () => {
  assert.equal(masquer("mon code ab12cd et 07 08 09 10 11 bloqué"), "mon code [code] et [numéro] bloqué");
  assert.equal(masquer("+2250708091011"), "[numéro]");
  assert.equal(masquer("code 483920"), "code [code]");
  assert.equal(masquer("le forfait à 1000F ou 500 pour 24h"), "le forfait à 1000F ou 500 pour 24h");
});

test("bulle : script valide, et rien n'est injectable depuis l'adresse", () => {
  const js = scriptBulle("https://exemple.test", 'a"</script>', "id");
  assert.doesNotThrow(() => new Function(js));
  assert.ok(!js.includes("</script>"));
  assert.doesNotThrow(() => new Function(RETIRER_BULLE));
  // Le téléphone n'a pas encore internet : la photo voyage avec la bulle.
  assert.match(js, /i\.src = "data:image\/webp;base64,/);
});

test("ticket perdu : la preuve d'achat vient de nos pages, et chaque refus dit quoi faire", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  assert.equal(commandeDuReferent(`https://safelinkhub.io/portal/pay?orderId=${id}&slug=x`), id);
  assert.equal(commandeDuReferent(`https://safelinkhub.io/portal/paid?slug=x&orderId=${id}`), id);
  assert.equal(commandeDuReferent("http://10.0.0.1/login"), "");
  assert.equal(phraseTicketPerdu({ found: true, ready: true, envoye: true, canal: "SMS", phone: "••• 11" }).ok, true);
  assert.match(phraseTicketPerdu({ found: true, ready: true, motif: "aucun_canal", support: { whatsapp: "+225 07" } }).texte, /WhatsApp \+225 07/);
  assert.match(phraseTicketPerdu({ found: false }).texte, /vendeur/);
});

test("ticket papier : retrouvé par le téléphone qui l'a utilisé, le plus récent d'abord", () => {
  const vente = (date: string, heure: string, code: string, mac: string) => `${date}-|-${heure}-|-${code}-|-200-|-10.0.0.9-|-${mac}-|-1d-|-01-JOUR-|-vc-1`;
  const journal = [
    vente("dec/20/2026", "08:00:00", "vieux1", MOI),
    vente("2026-12-24", "09:00:00", "neuf22", MOI.toLowerCase()),
    vente("dec/24/2026", "10:00:00", "autrui", AUTRE),
    vente("dec/25/2026", "10:00:00", AUTRE, MOI),
    vente("dec/25/2026", "10:00:00", "pay-aaaaaaaaaaaa", MOI),
    undefined,
    "illisible",
  ];
  assert.deepEqual(codesDuTelephone(journal, MOI), ["neuf22", "vieux1"]);
  assert.deepEqual(derniersJours(new Date("2027-01-01T05:00:00Z"), 2), ["2027-01-01", "jan/01/2027", "2026-12-31", "dec/31/2026"]);
});

test("valable : oui ou non d'abord, avec l'échéance", () => {
  assert.deepEqual(phraseValable("valide", "dec/26/2026 14:05:00"), { valable: true, texte: "Oui, ce ticket est valable. Il finit le 26 décembre à 14 h 05." });
  assert.match(phraseValable("valide", "vc-1-12.25.26-").texte, /^Oui.*pas encore servi/);
  assert.match(phraseValable("a_liberer").texte, /^Oui.*bloqué/);
  for (const etat of ["termine", "epuise", "desactive", "inconnu"] as const) assert.match(phraseValable(etat).texte, /^Non, /);
  assert.equal(phraseValable("injoignable").valable, null);
});

test("à la voix : la phrase ouvre le bon bouton, sinon le modèle répond", () => {
  assert.equal(lireDemande("J'ai perdu mon ticket"), "perdu");
  assert.equal(lireDemande("j'ai payé mais je n'ai pas reçu le code"), "perdu");
  assert.equal(lireDemande("Mon code ne marche pas"), "bloque");
  assert.equal(lireDemande("mon ticket est verrouillé"), "bloque");
  assert.equal(lireDemande("Est-ce que mon ticket est encore valable ?"), "valable");
  assert.equal(lireDemande("Mon forfait finit quand, il reste combien de temps"), null);
  assert.equal(lireDemande("comment acheter un forfait valable une semaine"), null);
  assert.equal(lireDemande("bonjour"), null);
});

test("Noura n'ouvre jamais internet : aucune commande d'accès dans son code", async () => {
  const routes = "src/app/api/portal/[slug]/noura";
  const fichiers = (await readdir(routes, { recursive: true })).filter((f) => f.endsWith(".ts")).map((f) => `${routes}/${f}`);
  assert.ok(fichiers.length >= 5);
  for (const f of [...fichiers, "src/lib/portal/debloquer-ticket.ts", "src/lib/portal/noura-portail.ts", "src/lib/portal/ticket-bloque.ts"]) {
    assert.doesNotMatch(await readFile(f, "utf8"), /active\/login|ip-binding|walled-garden|user\/add|cookie\/add|address-list|payment-lane/, f);
  }
});

test("un ticket appartient au premier téléphone qui l'a connecté", () => {
  const vente = (date: string, heure: string, code: string, mac: string) => `${date}-|-${heure}-|-${code}-|-200-|-10.0.0.9-|-${mac}-|-1d-|-01-JOUR-|-vc-1`;
  const journal = [vente("2026-12-24", "09:00:00", "abc", AUTRE), vente("dec/20/2026", "08:00:00", "abc", MOI.toLowerCase()), vente("2026-12-01", "08:00:00", "abcd", AUTRE), "sauvegarde", undefined];
  assert.equal(premierTelephone(journal, "abc"), MOI);
  assert.equal(premierTelephone(journal, "zzz"), "");
  assert.equal(premierTelephone([vente("2026-12-24", "09:00:00", "abc", "")], "abc"), "");
});

test("client revenu avec une nouvelle adresse : libéré si l'ancienne est partie", () => {
  const privee = "DA:11:22:33:44:55", usine = "00:11:22:33:44:55", usine2 = "00:11:22:33:44:66";
  assert.equal(retourDuClient(privee, [usine], []), true);
  assert.equal(retourDuClient(usine, [privee], [{ "idle-time": "6m" }]), true);
  // L'ancienne adresse est encore là : quelqu'un d'autre a le ticket.
  assert.equal(retourDuClient(privee, [usine], [{ "idle-time": "10s" }]), false);
  assert.equal(retourDuClient(privee, [usine], [{}]), false);
  // Deux adresses d'usine : deux appareils différents.
  assert.equal(retourDuClient(usine, [usine2], []), false);
  assert.equal(retourDuClient("", [privee], []), false);
  assert.equal(retourDuClient(privee, [], []), false);
  assert.equal(lireDemande("je suis revenu et mon code refuse mon téléphone"), "bloque");
  assert.equal(lireDemande("quelqu'un utilise mon ticket"), "bloque");
  assert.equal(lireDemande("mon adresse mac a changé"), "bloque");
  assert.equal(lireDemande("Je suis sorti du quartier, je suis revenu et le wifi ne me reconnaît plus"), "bloque");
  assert.equal(lireDemande("Laisse-moi entrer, mon adresse a changé"), "bloque");
  // Une question de réglage reste au modèle.
  assert.equal(lireDemande("Mon iPhone change d'adresse MAC tout seul, comment éviter ça ?"), null);
});
