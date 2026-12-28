import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import { portalOrders, routers, voucherRouters, vouchers } from "@/lib/db/schema";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { memeAppareil, motifDeconnexion, nomLisible } from "./appareils";
import { appareilsDesTickets, fichesDeLAdresse, fichesDuNom } from "./carnet-appareils";
import { codesAccordes } from "./demandes-accordees";
import { codesDuTelephone, derniersJours, ecritures, estUnTicket, horlogeFausse, jugerTicket, phraseValable, premierTelephone, retourDuClient, secondes, ticketsOrphelins, type EtatTicket, type TicketPossible, type Verdict } from "./ticket-bloque";

type Client = Awaited<ReturnType<typeof connectToRouter>>;

/** Écrite par le routeur quand un ticket n'est attaché à aucun appareil. */
const MAC_VIDE = "00:00:00:00:00:00";

async function lireTicket(client: Client, saisi: string, mac: string) {
  let code = saisi;
  let user: Record<string, string> | undefined;
  for (const essai of ecritures(saisi)) {
    [user] = await client.talk(["/ip/hotspot/user/print", `?name=${essai}`]);
    if (user) {
      code = essai;
      break;
    }
  }
  const sessions = await client.talk(["/ip/hotspot/active/print", `?user=${code}`]);
  const [horloge] = await client.talk(["/system/clock/print"]);
  const [profil] = user ? await client.talk(["/ip/hotspot/user/profile/print", `?name=${user.profile ?? "default"}`]) : [];
  const limite = profil?.["shared-users"] ?? "1";
  const verdict = jugerTicket({ user, sessions, horloge, mac, partage: limite === "unlimited" ? 0 : Number(limite) || 1 });
  const epingle = (user?.["mac-address"] ?? "").toUpperCase();
  return {
    code,
    /** Seulement s'il diffère du code. */
    motDePasse: user?.password && user.password !== user.name ? user.password : undefined,
    horloge,
    verdict,
    commentaire: user?.comment ?? "",
    epingle: epingle === MAC_VIDE ? "" : epingle,
    connectes: sessions.map((s) => (s["mac-address"] ?? "").toUpperCase()),
  };
}

/** Un ticket de revendeur dure un mois au plus. */
const JOURNAL_JOURS = 31;

/** Le journal MikHmon des derniers jours : en entier, il prend jusqu'à 45 s. */
async function lireJournal(client: Client, jours: number) {
  const dates = derniersJours(new Date(), jours);
  const lignes = await client.talk(
    ["/system/script/print", "=.proplist=name", ...dates.map((d) => `?source=${d}`), `?#${"|".repeat(dates.length - 1)}`],
    20_000,
  );
  return lignes.map((l) => l.name);
}

/**
 * À qui est ce ticket : le premier téléphone qui l'a connecté (journal MikHmon),
 * sinon celui de l'achat en ligne, sinon celui auquel le routeur l'a épinglé.
 */
async function proprietaire(client: Client, routerId: string, code: string, epingle: string): Promise<string> {
  for (const jours of [2, JOURNAL_JOURS]) {
    const mac = premierTelephone(await lireJournal(client, jours), code);
    if (mac) return mac;
  }
  const [achat] = await getDb()
    .select({ mac: portalOrders.mac })
    .from(portalOrders)
    .innerJoin(vouchers, eq(vouchers.id, portalOrders.voucherId))
    .where(and(eq(portalOrders.routerId, routerId), eq(vouchers.username, code)))
    .orderBy(asc(portalOrders.createdAt))
    .limit(1);
  return (achat?.mac || epingle).toUpperCase();
}

type Refus = Exclude<Verdict["etat"], "a_liberer" | "occupe">;

/**
 * Le verdict brut n'explique pas tout : une horloge fausse fait croire à un ticket
 * fini, et un ticket « inconnu » est souvent terminé, puis effacé par le routeur.
 */
async function preciser(client: Client, router: typeof routers.$inferSelect, code: string, etat: Refus, horloge?: Record<string, string>): Promise<{ etat: Refus; zone?: string }> {
  if (etat !== "termine" && etat !== "inconnu") return { etat };
  if (horlogeFausse(horloge)) return { etat: "horloge" };
  if (etat === "termine") return { etat };
  const [ailleurs] = await getDb()
    .select({ zone: routers.name })
    .from(vouchers)
    .innerJoin(voucherRouters, eq(voucherRouters.voucherId, vouchers.id))
    .innerJoin(routers, eq(routers.id, voucherRouters.routerId))
    .where(and(eq(vouchers.orgId, router.orgId), inArray(vouchers.username, ecritures(code)), ne(routers.id, router.id)))
    .limit(1);
  if (ailleurs) return { etat: "autre_zone", zone: ailleurs.zone };
  const journal = await lireJournal(client, JOURNAL_JOURS).catch(() => []);
  return { etat: ecritures(code).some((c) => premierTelephone(journal, c)) ? "termine" : "inconnu" };
}

/** Lecture seule : ce ticket est-il valable ? Rien n'est changé sur le routeur. */
export async function verifierTicket(router: typeof routers.$inferSelect, code: string, mac: string) {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return phraseValable("injoignable");
  }
  try {
    const lu = await lireTicket(client, code, mac);
    const { etat } = lu.verdict;
    if (etat === "a_liberer" || etat === "occupe") return { ...phraseValable(etat, lu.commentaire), code: lu.code };
    return { ...phraseValable((await preciser(client, router, code, etat, lu.horloge)).etat, lu.commentaire), code: lu.code };
  } catch {
    return phraseValable("injoignable");
  } finally {
    client.close();
  }
}

async function liberer(client: Client, code: string, verdict: { id: string; sessions: string[]; delierMac: boolean }) {
  // Le cookie d'abord : l'ancien téléphone reviendrait tout seul avec.
  for (const c of await client.talk(["/ip/hotspot/cookie/print", `?user=${code}`])) {
    if (c[".id"]) await client.talk(["/ip/hotspot/cookie/remove", `=.id=${c[".id"]}`]);
  }
  for (const id of verdict.sessions) await client.talk(["/ip/hotspot/active/remove", `=.id=${id}`]);
  if (verdict.delierMac) {
    // Seule écriture acceptée pour vider le champ (vide et « unset » refusés).
    await client.talk(["/ip/hotspot/user/set", `=.id=${verdict.id}`, `=mac-address=${MAC_VIDE}`]);
  }
}

/**
 * Le responsable a reconnu son client : le ticket est détaché de l'ancien
 * appareil, sans exiger le premier téléphone ni compter les déblocages.
 */
export async function libererPourLeClient(router: typeof routers.$inferSelect, saisi: string, mac: string): Promise<{ etat: EtatTicket; code: string; zone?: string }> {
  const client = await connectToRouter(router, 15_000);
  try {
    const { code, verdict, horloge } = await lireTicket(client, saisi, mac);
    if (verdict.etat !== "a_liberer" && verdict.etat !== "occupe") return { code, ...(await preciser(client, router, code, verdict.etat, horloge)) };
    await liberer(client, code, verdict);
    return { etat: "libere", code };
  } finally {
    client.close();
  }
}

/** Sur le Wi-Fi de ce routeur : une demande faite depuis internet n'obtient rien. */
const estPresent = async (client: Client, mac: string) => mac !== "" && (await client.talk(["/ip/hotspot/host/print", `?mac-address=${mac}`])).length > 0;

/**
 * Peut-il lier ce ticket à son numéro ? Le ticket doit être à lui : jamais utilisé,
 * ou déjà connecté par ce téléphone. Lire le code sur le papier d'un autre ne suffit
 * pas. « valide » = oui.
 */
export async function peutProteger(router: typeof routers.$inferSelect, saisi: string, mac: string): Promise<{ etat: EtatTicket; code: string }> {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return { etat: "injoignable", code: saisi };
  }
  try {
    if (!(await estPresent(client, mac))) return { etat: "absent", code: saisi };
    const { code, verdict, epingle, connectes, horloge } = await lireTicket(client, saisi, mac);
    const bon = ["valide", "deja_connecte", "mot_de_passe", "a_liberer", "occupe"].includes(verdict.etat);
    if (!bon) return { code, ...(await preciser(client, router, code, verdict.etat as Refus, horloge)) };
    const premier = await proprietaire(client, router.id, code, epingle);
    const sien =
      verdict.etat === "deja_connecte" ||
      premier === mac ||
      (premier === "" && connectes.length === 0) ||
      (await fichesDeLAdresse(router.id, mac)).some((f) => f.code === code);
    if (sien) return { etat: "valide", code };
    if (verdict.etat === "occupe") return { etat: "pas_premier", code };
    // Le même téléphone, revenu avec une autre adresse.
    const anciennes = [...new Set([premier, epingle, ...connectes])].filter(Boolean);
    const hotes = [];
    for (const m of anciennes) hotes.push(...(await client.talk(["/ip/hotspot/host/print", `?mac-address=${m}`])));
    return { etat: retourDuClient(mac, anciennes, hotes) ? "valide" : "pas_premier", code };
  } catch (error) {
    console.warn("[noura:portail] protection", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable", code: saisi };
  } finally {
    client.close();
  }
}

/** Le numéro et le code secret sont bons : le premier ticket encore valable est rendu. */
export async function rendreTicketProtege(router: typeof routers.$inferSelect, codes: string[], mac: string): Promise<{ etat: EtatTicket; code: string; motDePasse?: string }> {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return { etat: "injoignable", code: "" };
  }
  try {
    if (!(await estPresent(client, mac))) return { etat: "absent", code: "" };
    let refus: { etat: EtatTicket; code: string } = { etat: "inconnu", code: "" };
    for (const saisi of codes) {
      const { code, verdict, motDePasse, horloge } = await lireTicket(client, saisi, mac);
      if (verdict.etat === "a_liberer" || verdict.etat === "occupe") {
        // Même plafond que Noura : deux amis ne se passent pas un ticket toute la journée.
        if (!(await enforcePublicSubmissionRateLimit("portal_liberer", `${router.id}:${code}`)).allowed) return { etat: "trop", code };
        await liberer(client, code, verdict);
        return { etat: "libere", code, motDePasse };
      }
      if (verdict.etat === "valide" || verdict.etat === "deja_connecte" || verdict.etat === "mot_de_passe") return { etat: verdict.etat, code, motDePasse };
      if (refus.code === "") refus = { code, ...(await preciser(client, router, code, verdict.etat, horloge)) };
    }
    return refus;
  } catch (error) {
    console.warn("[noura:portail] ticket protégé", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable", code: "" };
  } finally {
    client.close();
  }
}

/**
 * Les tickets encore bons dont le téléphone n'est plus sur le Wi-Fi, du plus
 * récent au plus ancien : ceux qu'un client à l'adresse changée a pu perdre.
 */
export async function ticketsSansTelephone(router: typeof routers.$inferSelect, appareil: string | null = null): Promise<TicketPossible[]> {
  const client = await connectToRouter(router, 15_000);
  try {
    const journal = await lireJournal(client, JOURNAL_JOURS);
    const users = await client.talk(["/ip/hotspot/user/print", "=.proplist=.id,name,comment,disabled,uptime,limit-uptime,bytes-in,bytes-out,limit-bytes-total"], 30_000);
    const actifs = await client.talk(["/ip/hotspot/active/print", "=.proplist=user"]);
    const hotes = await client.talk(["/ip/hotspot/host/print", "=.proplist=mac-address"]);
    const [horloge] = await client.talk(["/system/clock/print"]);
    const tickets = ticketsOrphelins({ journal, users, actifs, hotes, horloge });
    const carnet = await appareilsDesTickets(router.id, tickets.map((t) => t.code));
    return tickets
      .map((t) => {
        const nom = carnet.get(t.code)?.name;
        return { ...t, appareil: nomLisible(nom), memeModele: !!nom && nom.toLowerCase() === appareil?.toLowerCase() };
      })
      .sort((a, b) => Number(b.memeModele) - Number(a.memeModele));
  } finally {
    client.close();
  }
}

/**
 * Rend un ticket à son propriétaire : l'autre appareil est déconnecté (« Active »
 * de MikroTik), son cookie et l'épinglage effacés. Durée et consommation restent.
 */
export async function debloquerTicket(
  router: typeof routers.$inferSelect,
  saisi: string,
  mac: string,
): Promise<{ etat: EtatTicket; code: string; zone?: string }> {
  const rendre = (etat: EtatTicket, code = saisi) => ({ etat, code });
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return rendre("injoignable");
  }
  try {
    const { code, verdict, epingle, connectes, horloge } = await lireTicket(client, saisi, mac);
    if (verdict.etat !== "a_liberer" && verdict.etat !== "occupe") return { code, ...(await preciser(client, router, code, verdict.etat, horloge)) };

    // Une adresse recopiée depuis internet ne déconnecte personne.
    if (!mac || (await client.talk(["/ip/hotspot/host/print", `?mac-address=${mac}`])).length === 0) return rendre("absent");
    const premier = await proprietaire(client, router.id, code, epingle);
    let retour = false;
    if (premier !== mac) {
      // Personne ne s'en sert : le client a pu revenir avec une nouvelle adresse.
      if (verdict.etat === "a_liberer") {
        const anciennes = [...new Set([premier, epingle, ...connectes])].filter(Boolean);
        const hotes = [];
        for (const m of anciennes) hotes.push(...(await client.talk(["/ip/hotspot/host/print", `?mac-address=${m}`])));
        retour = retourDuClient(mac, anciennes, hotes);
      }
      if (!retour) return rendre(premier ? "pas_premier" : "premier_inconnu");
    }

    // Deux fois par jour : deux personnes qui se passent le même ticket ne
    // doivent pas s'en servir comme d'un interrupteur.
    if (!(await enforcePublicSubmissionRateLimit("portal_liberer", `${router.id}:${code}`)).allowed) return rendre("trop");

    await liberer(client, code, verdict);
    return rendre(retour ? "libere_retour" : "libere", code);
  } catch (error) {
    console.warn("[noura:portail] ticket", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return rendre("injoignable");
  } finally {
    client.close();
  }
}

/** `bloque` : retrouvé, mais un autre appareil l'occupe ou le retient. */
export type TicketDuTelephone = (
  | { etat: "trouve"; code: string; motDePasse?: string; bloque: boolean }
  /** `probable` : pour le responsable seulement, un même modèle ne prouve rien. */
  | { etat: "termine" | "aucun"; probable?: string }
  | { etat: "deja_connecte" | "absent" | "injoignable" }
) & {
  /** Le nom que ce téléphone donne au Wi-Fi, tel quel. */
  appareil?: string | null;
  /** Pourquoi la connexion s'est coupée, si le client le demande. */
  motif?: string;
};

/**
 * Le dernier ticket encore bon utilisé par CE téléphone, acheté en ligne ou chez
 * un revendeur. Rien ne lie un ticket papier à un numéro : le lien, c'est
 * l'appareil. Il doit donc être sur le Wi-Fi de ce routeur, non connecté : une
 * adresse recopiée depuis internet n'ouvre rien.
 *
 * `memoire` : les derniers codes saisis sur le portail, gardés par le navigateur.
 * Ils survivent à un changement d'adresse MAC, et ne valent que s'ils sont bons.
 * `expliquer` : « mon ticket s'est déconnecté », on cherche aussi le motif.
 */
export async function ticketDuTelephone(router: typeof routers.$inferSelect, mac: string, memoire: string[] = [], expliquer = false): Promise<TicketDuTelephone> {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return { etat: "injoignable" };
  }
  try {
    const hotes = await client.talk(["/ip/hotspot/host/print", `?mac-address=${mac}`]);
    if (hotes.length === 0) return { etat: "absent" };
    const motifPour = async (code: string | undefined) => {
      if (!expliquer || !code) return "";
      const lignes = await client.talk(["/log/print", "=.proplist=message"], 15_000).catch(() => []);
      const [systeme] = await client.talk(["/system/resource/print", "=.proplist=uptime"]).catch(() => []);
      // Selon le routeur, chaque ligne est nue, préfixée « ->: », ou écrite des deux façons.
      const siennes = lignes
        .map((l) => (l.message ?? "").replace(/^->:\s*/, "").trim())
        .filter((m) => m.startsWith(`${code} (`))
        .filter((m, i, toutes) => m !== toutes[i - 1]);
      return motifDeconnexion(siennes, systeme?.uptime ? secondes(systeme.uptime) : null);
    };
    const [bail] = await client.talk(["/ip/dhcp-server/lease/print", "=.proplist=host-name", `?mac-address=${mac}`]).catch(() => []);
    const appareil = bail?.["host-name"]?.slice(0, 64) || null;
    if (hotes.some((h) => h.authorized === "true")) {
      const [session] = expliquer ? await client.talk(["/ip/hotspot/active/print", "=.proplist=user", `?mac-address=${mac}`]) : [];
      return { etat: "deja_connecte", appareil, motif: await motifPour(session?.user) };
    }
    const [horloge] = await client.talk(["/system/clock/print"]);

    const vus = new Set<string>();
    const premierBon = async (codes: (string | undefined)[]) => {
      // Un client régulier a des dizaines de tickets finis : les plus récents suffisent.
      for (const code of codes.filter(estUnTicket).slice(0, 8)) {
        if (vus.has(code)) continue;
        vus.add(code);
        const [user] = await client.talk(["/ip/hotspot/user/print", `?name=${code}`]);
        const { etat } = jugerTicket({ user, sessions: [], horloge, mac });
        if (etat === "valide" || etat === "a_liberer" || etat === "mot_de_passe") return code;
      }
      return null;
    };

    // Lectures immédiates d'abord : le cookie du téléphone, puis le ticket épinglé à lui.
    const cookies = await client.talk(["/ip/hotspot/cookie/print", `?mac-address=${mac}`]);
    const epingles = await client.talk(["/ip/hotspot/user/print", "=.proplist=name", `?mac-address=${mac}`]);
    let code =
      (await premierBon(await codesAccordes(router.id, mac))) ??
      (await premierBon([...cookies.map((c) => c.user), ...epingles.map((u) => u.name)])) ??
      // Le carnet voit aussi le 2e téléphone d'un ticket, absent du journal des ventes.
      (await premierBon((await fichesDeLAdresse(router.id, mac)).map((f) => f.code))) ??
      (await premierBon(memoire.slice(0, 3)));

    for (const jours of [2, JOURNAL_JOURS]) {
      if (code) break;
      code = await premierBon(codesDuTelephone(await lireJournal(client, jours), mac));
    }
    // Ce que ce téléphone a utilisé sous CETTE adresse ; ce qui suit vient d'une autre.
    // Un code gardé en mémoire peut être une faute de frappe : il ne prouve pas un ticket fini.
    const siens = [...vus].filter((c) => !memoire.includes(c)).length;
    let probable: string | undefined;
    if (!code && appareil) {
      const presents = await client.talk(["/ip/hotspot/host/print", "=.proplist=mac-address,idle-time"], 15_000);
      const { sur, fiches } = memeAppareil({ mac, name: appareil }, await fichesDuNom(router.id, appareil), presents);
      if (sur) code = await premierBon(fiches.map((f) => f.code));
      else {
        const bons: string[] = [];
        for (const f of new Set(fiches.map((x) => x.code).slice(0, 8))) if (await premierBon([f])) bons.push(f);
        // Deux tickets possibles : le responsable choisit dans la liste, on ne penche pas.
        if (bons.length === 1) probable = bons[0];
      }
    }
    if (code) {
      const { verdict, motDePasse } = await lireTicket(client, code, mac);
      return { etat: "trouve", code, motDePasse, bloque: verdict.etat === "a_liberer" || verdict.etat === "occupe", appareil, motif: await motifPour(code) };
    }
    return { etat: siens > 0 ? "termine" : "aucun", probable, appareil };
  } catch (error) {
    console.warn("[noura:portail] téléphone", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable" };
  } finally {
    client.close();
  }
}
