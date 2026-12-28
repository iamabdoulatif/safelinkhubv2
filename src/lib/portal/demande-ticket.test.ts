import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { scriptBulle } from "./bulle";
import { marque, memeAppareil, motifDeconnexion, nomLisible, nomPropre } from "./appareils";
import { lireDemande } from "./ticket-perdu";
import { ecritures, horlogeFausse, ticketsOrphelins } from "./ticket-bloque";

// Vraies fonctions ; base, session et MikroTik remplacés.
const root = process.cwd();
type Row = Record<string, unknown>;
type Etat = { role: string; tables: Record<string, Row[]>; wheres: [string, SQL][]; ecrits: [string, string, Row][]; menus: Record<string, Row[]>; envoyes: string[][] };
const g = globalThis as typeof globalThis & { __d: Etat };
const STUBS: Record<string, string> = {
  "next/cache": "export const revalidatePath = () => {};",
  "@/lib/public-rate-limit": "export const enforcePublicSubmissionRateLimit = async () => ({ allowed: true });",
  "@/lib/auth/email": "export const sendNoticeEmail = async () => true;",
  "@/lib/notifications/notification-delivery": "export const sendAlertExtras = async () => {}; export const wantsAlertEmail = async () => false;",
  "@/lib/auth/session": `
import { can } from "@/lib/auth/roles";
export const isSuperAdmin = (r) => r === "superadmin";
export const requireCapability = async (c) => (can(globalThis.__d.role, c) ? { userId: "u", orgId: "o", role: globalThis.__d.role } : null);`,
  "@/lib/db": `
import { PgDialect } from "drizzle-orm/pg-core";
const nom = (t) => t[Symbol.for("drizzle:Name")];
const d = () => globalThis.__d;
const lire = (t) => {
  const q = Promise.resolve(d().tables[nom(t)] ?? []);
  for (const m of ["limit", "orderBy", "innerJoin", "returning"]) q[m] = () => q;
  q.where = (w) => {
    d().wheres.push([nom(t), w]);
    if (nom(t) !== "ticket_devices") return q;
    // Le carnet se lit par adresse OU par nom : la simulation doit en tenir compte.
    const { params } = new PgDialect().sqlToQuery(w);
    const f = Promise.resolve((d().tables[nom(t)] ?? []).filter((l) => params.includes(l.mac) || params.includes(l.name)));
    for (const m of ["limit", "orderBy"]) f[m] = () => f;
    return f;
  };
  return q;
};
export const getDb = () => ({
  select: () => ({ from: lire }),
  insert: (t) => ({ values: (v) => { d().ecrits.push(["insert", nom(t), v]); return { returning: async () => [{ id: "neuve" }], onConflictDoUpdate: async () => {} }; } }),
  update: (t) => ({ set: (v) => ({ where: () => { d().ecrits.push(["update", nom(t), v]); const q = Promise.resolve([{ id: "x" }]); q.returning = () => q; return q; } }) }),
});`,
  "@/lib/mikrotik/router-sync": `
export const connectToRouter = async () => ({ close() {}, async talk([cmd, ...mots]) {
  const d = globalThis.__d;
  d.envoyes.push([cmd, ...mots]);
  if (!cmd.endsWith("/print")) return [];
  const filtres = mots.filter((m) => /^\\?[a-z-]+=/.test(m) && !m.startsWith("?source=")).map((m) => m.slice(1).split(/=(.*)/));
  return (d.menus[cmd.slice(0, -6)] ?? []).filter((l) => filtres.every(([k, v]) => l[k] === v));
} });`,
};
async function charger<T>(fichier: string): Promise<T> {
  const out = await build({
    entryPoints: [join(root, fichier)], bundle: true, write: false, platform: "node", format: "cjs", external: ["drizzle-orm", "drizzle-orm/*"],
    plugins: [{ name: "s", setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "s" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "s" }, (a) => ({ loader: "js", resolveDir: root, contents: STUBS[a.path] }));
    } }],
  });
  const m = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports);
  return m.exports as T;
}
const tickets = charger<typeof import("./debloquer-ticket")>("src/lib/portal/debloquer-ticket.ts");
const actions = charger<typeof import("./demande-actions")>("src/lib/portal/demande-actions.ts");

const NEUVE = "DA:11:22:33:44:55", ANCIENNE = "9A:11:22:33:44:55", USINE = "00:11:22:33:44:55";
const routeur = { id: "r", orgId: "o", name: "Zone Marché" } as never;
const maintenant = () => new Date().toISOString().slice(0, 19).split("T");
const vente = (code: string, mac: string) => ({ name: `${maintenant()[0]}-|-08:00:00-|-${code}-|-500-|-10.0.0.9-|-${mac}-|-7d-|-01-SEMAINE-|-vc-1` });
function poser(menus: Record<string, Row[]> = {}, tables: Record<string, Row[]> = {}, role = "admin") {
  const [date, time] = maintenant();
  g.__d = {
    role, wheres: [], ecrits: [], envoyes: [], tables,
    menus: { "/system/clock": [{ date, time }], "/ip/hotspot/host": [{ "mac-address": NEUVE, authorized: "false" }], "/ip/hotspot/user": [{ ".id": "*1", name: "1sab12", comment: "vc-1-12.25.26-", profile: "01-SEMAINE" }], ...menus },
  };
}
const ecritures_ = () => g.__d.envoyes.filter(([c]) => !c.endsWith("/print")).map((m) => m.join(" "));

test("ticket papier retrouvé après un changement d'adresse, par la mémoire du téléphone", async () => {
  const { ticketDuTelephone } = await tickets;
  poser({ "/system/script": [vente("1sab12", ANCIENNE)] });
  // Aucune trace pour cette nouvelle adresse : sans la mémoire, rien n'est donné.
  assert.equal((await ticketDuTelephone(routeur, NEUVE)).etat, "aucun");
  assert.deepEqual(await ticketDuTelephone(routeur, NEUVE, ["faux99", "1sab12"]), { etat: "trouve", code: "1sab12", motDePasse: undefined, bloque: false, appareil: null, motif: "" });
  // Une faute de frappe gardée en mémoire n'est pas « un ticket terminé ».
  assert.equal((await ticketDuTelephone(routeur, NEUVE, ["faux99"])).etat, "aucun");
  // Téléphone absent du Wi-Fi : un code n'est pas confirmé depuis internet.
  poser({ "/ip/hotspot/host": [] });
  assert.deepEqual(await ticketDuTelephone(routeur, NEUVE, ["1sab12"]), { etat: "absent" });
});

test("ticket rendu par le responsable : remis au téléphone de la demande", async () => {
  const { ticketDuTelephone } = await tickets;
  poser({}, { ticket_requests: [{ code: "1sab12" }] });
  const r = await ticketDuTelephone(routeur, NEUVE);
  assert.equal(r.etat === "trouve" && r.code, "1sab12");
  const [, where] = g.__d.wheres.find(([t]) => t === "ticket_requests")!;
  const { sql, params } = new PgDialect().sqlToQuery(where);
  assert.match(sql, /"router_id" = .*"mac" = .*"status" = /);
  assert.ok(params.includes(NEUVE) && params.includes("accepted"));
});

const bail = (nom: string) => ({ "/ip/dhcp-server/lease": [{ "mac-address": NEUVE, "host-name": nom }] });
const fiche = (code: string, name: string, mac = ANCIENNE) => ({ code, name, mac, lastSeenAt: new Date() });

test("adresse changée : le nom propre à l'appareil prouve, le modèle ne prouve pas", async () => {
  const { ticketDuTelephone } = await tickets;
  poser(bail("android-1f3a9c0b7d2e4f56"), { ticket_devices: [fiche("1sab12", "android-1f3a9c0b7d2e4f56")] });
  const sur = await ticketDuTelephone(routeur, NEUVE);
  assert.equal(sur.etat === "trouve" && sur.code, "1sab12");

  // Deux clients ont le même modèle : rien n'est donné, c'est un indice pour le responsable.
  poser(bail("TECNO-POP-10"), { ticket_devices: [fiche("1sab12", "TECNO-POP-10")] });
  assert.deepEqual(await ticketDuTelephone(routeur, NEUVE), { etat: "aucun", probable: "1sab12", appareil: "TECNO-POP-10" });

  // Son téléphone est encore sur le Wi-Fi : c'est donc quelqu'un d'autre.
  poser({ ...bail("Awa-s-iPhone"), "/ip/hotspot/host": [{ "mac-address": NEUVE }, { "mac-address": ANCIENNE, "idle-time": "4s" }] }, { ticket_devices: [fiche("1sab12", "Awa-s-iPhone")] });
  assert.deepEqual(await ticketDuTelephone(routeur, NEUVE), { etat: "aucun", probable: undefined, appareil: "Awa-s-iPhone" });
});

test("route du portail : le ticket probable ne sort jamais vers le client", async () => {
  const source = await readFile("src/app/api/portal/[slug]/noura/telephone/route.ts", "utf8");
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ""), /probable/);
});

test("ticket déconnecté : le code, et la raison lue sur la borne", async () => {
  const { ticketDuTelephone } = await tickets;
  poser({
    "/ip/hotspot/cookie": [{ ".id": "*c", user: "1sab12", "mac-address": NEUVE }],
    "/log": [{ message: "1sab12 (10.0.0.9): logged in" }, { message: "->: 1sab12 (10.0.0.9): logged out: keepalive timeout" }, { message: "1sab12 (10.0.0.9): logged out: keepalive timeout" }, { message: "autre1 (10.0.0.8): logged out: admin reset" }],
    "/system/resource": [{ uptime: "3d2h" }],
  });
  const r = await ticketDuTelephone(routeur, NEUVE, [], true);
  assert.equal(r.etat === "trouve" && r.code, "1sab12");
  assert.match(r.motif ?? "", /éloigné/);

  // Certains routeurs n'écrivent que la variante « ->: ».
  const cookie = { "/ip/hotspot/cookie": [{ ".id": "*c", user: "1sab12", "mac-address": NEUVE }], "/system/resource": [{ uptime: "3d2h" }] };
  const coupe = (ip: string) => ({ message: `->: 1sab12 (${ip}): logged out: host removed: limiting addresses per mac` });
  poser({ ...cookie, "/log": [coupe("10.0.0.2"), coupe("10.0.0.3"), coupe("10.0.0.2")] });
  assert.match((await ticketDuTelephone(routeur, NEUVE, [], true) as { motif?: string }).motif ?? "", /deux adresses/);
  // Les deux variantes d'UNE coupure ne comptent qu'une fois.
  poser({ ...cookie, "/log": [coupe("10.0.0.2"), { message: coupe("10.0.0.2").message.slice(4) }, coupe("10.0.0.3")] });
  assert.doesNotMatch((await ticketDuTelephone(routeur, NEUVE, [], true) as { motif?: string }).motif ?? "", /deux adresses/);
});

test("majuscule du clavier, autre zone, ticket effacé, horloge fausse : le vrai motif", async () => {
  const { debloquerTicket, verifierTicket } = await tickets;
  poser();
  assert.deepEqual(await debloquerTicket(routeur, "1SAB12", NEUVE), { etat: "valide", code: "1sab12" });
  poser({}, { vouchers: [{ zone: "Zone Gare" }] });
  assert.deepEqual(await debloquerTicket(routeur, "ailleurs1", NEUVE), { code: "ailleurs1", etat: "autre_zone", zone: "Zone Gare" });
  poser({ "/system/script": [vente("fini77", ANCIENNE)] });
  assert.equal((await debloquerTicket(routeur, "fini77", NEUVE)).etat, "termine");
  assert.equal((await debloquerTicket(routeur, "jamais1", NEUVE)).etat, "inconnu");
  poser({ "/system/clock": [{ date: "2024-01-02", time: "00:03:00" }] });
  assert.equal((await debloquerTicket(routeur, "jamais1", NEUVE)).etat, "horloge");
  assert.equal((await verifierTicket(routeur, "jamais1", NEUVE)).valable, null);
  poser({ "/ip/hotspot/user": [{ ".id": "*1", name: "awa", password: "4455", comment: "" }] });
  assert.equal((await debloquerTicket(routeur, "awa", NEUVE)).etat, "mot_de_passe");
});

test("le ticket d'un autre reste à lui : on propose le responsable, sans rien écrire", async () => {
  const { debloquerTicket } = await tickets;
  poser({
    "/ip/hotspot/user": [{ ".id": "*1", name: "1sab12", comment: "vc-1", "mac-address": USINE }],
    "/ip/hotspot/host": [{ "mac-address": NEUVE }, { "mac-address": USINE, "idle-time": "3s" }],
    "/system/script": [vente("1sab12", USINE)],
  });
  assert.equal((await debloquerTicket(routeur, "1sab12", NEUVE)).etat, "pas_premier");
  assert.deepEqual(ecritures_(), []);
});

test("accord du responsable : l'ancien appareil est détaché, et le code enregistré", async () => {
  const { accepterDemande, listerDemandes, refuserDemande } = await actions;
  const ouverte = [{ demande: { mac: NEUVE }, router: { id: "r", orgId: "o", name: "Zone Marché" } }];
  poser({
    "/ip/hotspot/user": [{ ".id": "*1", name: "1sab12", comment: "vc-1", "mac-address": ANCIENNE }],
    "/ip/hotspot/cookie": [{ ".id": "*c", user: "1sab12" }],
  }, { ticket_requests: ouverte });
  assert.deepEqual(await accepterDemande("d", " 1SAB12 "), { success: true });
  assert.deepEqual(ecritures_(), ["/ip/hotspot/cookie/remove =.id=*c", "/ip/hotspot/user/set =.id=*1 =mac-address=00:00:00:00:00:00"]);
  const [, , valeurs] = g.__d.ecrits[0];
  assert.deepEqual([valeurs.status, valeurs.code, valeurs.decidedBy], ["accepted", "1sab12", "u"]);

  // Ticket fini ou faux : la demande reste ouverte.
  poser({}, { ticket_requests: ouverte });
  assert.ok("error" in (await accepterDemande("d", "nexistepas")));
  assert.deepEqual(g.__d.ecrits, []);

  // Lecteur : ni liste ni accord. Membre limité à un site : ses zones seulement.
  poser({}, { ticket_requests: ouverte }, "viewer");
  assert.deepEqual(await listerDemandes(), []);
  assert.ok("error" in (await accepterDemande("d", "1sab12")) && "error" in (await refuserDemande("d")));
  assert.deepEqual([g.__d.envoyes, g.__d.ecrits], [[], []]);
  poser({}, { ticket_requests: [], site_members: [{ siteId: "s1" }] }, "sales_agent");
  assert.ok("error" in (await accepterDemande("d", "1sab12")));
  assert.match(new PgDialect().sqlToQuery(g.__d.wheres.find(([t]) => t === "ticket_requests")![1]).sql, /"org_id" = .*"site_id" in/);
});

test("tickets proposés au responsable : encore bons, sans leur téléphone, le plus récent d'abord", () => {
  const ligne = (jour: string, code: string, mac: string) => `2026-12-${jour}-|-08:00:00-|-${code}-|-500-|-10.0.0.9-|-${mac}-|-7d-|-01-SEMAINE-|-vc`;
  const r = ticketsOrphelins({
    journal: [ligne("20", "vieux1", ANCIENNE), ligne("24", "neuf22", ANCIENNE), ligne("24", "present", USINE), ligne("24", "enligne", ANCIENNE), ligne("10", "fini33", ANCIENNE), ligne("23", "efface", ANCIENNE)],
    users: ["vieux1", "neuf22", "present", "enligne"].map((name) => ({ ".id": name, name, comment: "dec/31/2026 08:00:00" })).concat([{ ".id": "f", name: "fini33", comment: "dec/17/2026 08:00:00" }]),
    actifs: [{ user: "enligne" }],
    hotes: [{ "mac-address": USINE }],
    horloge: { date: "2026-12-25", time: "10:00:00" },
  });
  assert.deepEqual(r.map((t) => t.code), ["neuf22", "vieux1"]);
  assert.deepEqual([r[0].forfait, r[0].depuis], ["01-SEMAINE", "24/12/2026 08:00"]);
});

test("horloge : un fuseau ou une fin de mois ne sont pas une panne", () => {
  const h = (date: string, time: string) => ({ date, time });
  assert.equal(horlogeFausse(h("2026-02-28", "23:59:00"), new Date("2026-03-01T00:01:00Z")), false);
  assert.equal(horlogeFausse(h("dec/25/2026", "22:00:00"), new Date("2026-12-26T09:00:00Z")), false);
  assert.equal(horlogeFausse(h("jan/02/1970", "00:03:00"), new Date("2026-12-26T09:00:00Z")), true);
  assert.equal(horlogeFausse(undefined), false);
  assert.deepEqual(ecritures("Ab1"), ["Ab1", "ab1", "AB1"]);
});

test("la bulle garde les trois derniers codes saisis, et complète une bulle déjà gravée", () => {
  const stock = new Map<string, string>([["slh_codes", '["b2222","c3333","d4444"]']]);
  const localStorage = { getItem: (k: string) => stock.get(k) ?? null, setItem: (k: string, v: string) => void stock.set(k, v) };
  let envoi = (() => {}) as (e: unknown) => void;
  const gravee = { href: "ancien" };
  const document = { getElementById: () => gravee, addEventListener: (_: string, f: typeof envoi) => { envoi = f; } };
  new Function("window", "document", "localStorage", scriptBulle("https://exemple.test", "z", "r"))({ SLH_PORTAL: { mac: NEUVE } }, document, localStorage);
  assert.equal(new URLSearchParams(gravee.href.split("#")[1]).get("codes"), "b2222,c3333,d4444");
  envoi({ target: { username: { value: " a1111 " } } });
  assert.equal(stock.get("slh_codes"), '["a1111","b2222","c3333"]');
  envoi({ target: { username: { value: "<script>" } } });
  assert.equal(stock.get("slh_codes"), '["a1111","b2222","c3333"]');
  // Stockage interdit par la fenêtre Wi-Fi : la bulle marche quand même.
  assert.doesNotThrow(() => new Function("window", "document", "localStorage", scriptBulle("https://e.t", "z", "r"))({}, document, undefined));
});

test("noms de téléphone relevés sur de vraies zones", () => {
  for (const n of ["android-1f3a9c0b7d2e4f56", "A12-de-Awa", "Awa-s-iPhone", "Koffi-s-A54"]) assert.equal(nomPropre(n), true, n);
  for (const n of ["TECNO-POP-10", "Galaxy-A06", "Redmi-Note-13-Pro", "iPhone", "Infinix-SMART-9", "localhost", "", null]) assert.equal(nomPropre(n), false, String(n));
  assert.deepEqual(["Galaxy-A06", "itel-A56", "REDMI-15C", "Infinix-HOT-40i", "A06-de-Awa", "inconnu"].map(marque), ["Samsung", "itel", "Xiaomi", "Infinix", "Samsung", null]);
  assert.deepEqual(["TECNO-POP-10", "A06-de-Awa", "Galaxy-A06", "android-1f3a9c0b7d2e4f56", "localhost", null].map(nomLisible), ["TECNO POP 10", "Samsung A06 de Awa", "Galaxy A06", null, null, null]);
});

test("deux adresses d'usine au même nom restent deux téléphones", () => {
  const f = { code: "x", mac: "00:11:22:33:44:66", name: "Awa-s-iPhone", lastSeenAt: new Date() };
  assert.deepEqual(memeAppareil({ mac: USINE, name: "Awa-s-iPhone" }, [f], []).fiches, []);
  assert.equal(memeAppareil({ mac: NEUVE, name: "awa-s-iphone" }, [f], []).fiches.length, 1);
  assert.equal(memeAppareil({ mac: NEUVE, name: null }, [{ ...f, name: null }], []).fiches.length, 0);
});

test("motif de coupure : lu, jamais inventé", () => {
  const parti = (m: string) => `x (10.0.0.2): logged out: ${m}`;
  assert.match(motifDeconnexion(Array(3).fill(parti("host removed: limiting addresses per mac")), 9e5), /deux adresses/);
  assert.match(motifDeconnexion([parti("keepalive timeout"), parti("admin reset")], 9e5), /coupée depuis la borne/);
  assert.match(motifDeconnexion(["x (10.0.0.2): login failed: no more sessions are allowed for user <x>"], 9e5), /autre appareil/);
  assert.match(motifDeconnexion([], 600), /redémarré il y a 10 minutes/);
  assert.equal(motifDeconnexion([], 9e5), "");
  assert.equal(motifDeconnexion([], null), "");
});

test("questions des clients : la bonne réponse, à l'écrit comme à la voix", () => {
  for (const [phrase, attendu] of [
    ["mon ticket est déconnecté du wifi", "deconnecte"],
    ["la connexion s'est coupée d'un coup", "deconnecte"],
    ["je ne me souviens plus de mon code", "oublie"],
    ["j'ai oublié mon ticket", "oublie"],
    ["J'ai perdu mon ticket", "perdu"],
    ["Mon ticket est bloqué", "bloque"],
    ["comment acheter un forfait", null],
    ["le wifi est lent", null],
  ] as const) assert.equal(lireDemande(phrase), attendu, phrase);
});

test("carnet : une ligne par ticket et téléphone, sans compte d'itinérance, et pas à chaque lecture", async () => {
  const { noterAppareils } = await charger<typeof import("./carnet-appareils")>("src/lib/portal/carnet-appareils.ts");
  const ecrits: Row[] = [];
  let lectures = 0;
  poser();
  const client = { talk: async () => (lectures++, [{ "mac-address": NEUVE, "host-name": "TECNO-POP-10" }]) };
  const actifs = [{ user: "1sab12", "mac-address": NEUVE }, { user: "1sab12", "mac-address": NEUVE.toLowerCase() }, { user: NEUVE, "mac-address": NEUVE }, { user: "sansmac" }];
  g.__d.ecrits = { push: (e: [string, string, Row[]]) => ecrits.push(...e[2]) } as never;
  await noterAppareils(client as never, "r-carnet", actifs as never, 1000);
  await noterAppareils(client as never, "r-carnet", actifs as never, 1000);
  assert.deepEqual(ecrits, [{ routerId: "r-carnet", code: "1sab12", mac: NEUVE, name: "TECNO-POP-10" }]);
  assert.equal(lectures, 1);
});
