import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import { portalOrders, routers, voucherRouters, vouchers } from "@/lib/db/schema";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { codesAccordes } from "./demande-ticket";
import { codesDuTelephone, derniersJours, ecritures, estUnTicket, horlogeFausse, jugerTicket, phraseValable, premierTelephone, retourDuClient, ticketsOrphelins, type EtatTicket, type TicketPossible, type Verdict } from "./ticket-bloque";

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

/**
 * Les tickets encore bons dont le téléphone n'est plus sur le Wi-Fi, du plus
 * récent au plus ancien : ceux qu'un client à l'adresse changée a pu perdre.
 */
export async function ticketsSansTelephone(router: typeof routers.$inferSelect): Promise<TicketPossible[]> {
  const client = await connectToRouter(router, 15_000);
  try {
    const journal = await lireJournal(client, JOURNAL_JOURS);
    const users = await client.talk(["/ip/hotspot/user/print", "=.proplist=.id,name,comment,disabled,uptime,limit-uptime,bytes-in,bytes-out,limit-bytes-total"], 30_000);
    const actifs = await client.talk(["/ip/hotspot/active/print", "=.proplist=user"]);
    const hotes = await client.talk(["/ip/hotspot/host/print", "=.proplist=mac-address"]);
    const [horloge] = await client.talk(["/system/clock/print"]);
    return ticketsOrphelins({ journal, users, actifs, hotes, horloge });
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
export type TicketDuTelephone = { etat: "trouve"; code: string; motDePasse?: string; bloque: boolean } | { etat: "deja_connecte" | "termine" | "aucun" | "absent" | "injoignable" };

/**
 * Le dernier ticket encore bon utilisé par CE téléphone, acheté en ligne ou chez
 * un revendeur. Rien ne lie un ticket papier à un numéro : le lien, c'est
 * l'appareil. Il doit donc être sur le Wi-Fi de ce routeur, non connecté : une
 * adresse recopiée depuis internet n'ouvre rien.
 *
 * `memoire` : les derniers codes saisis sur le portail, gardés par le navigateur.
 * Ils survivent à un changement d'adresse MAC, et ne valent que s'ils sont bons.
 */
export async function ticketDuTelephone(router: typeof routers.$inferSelect, mac: string, memoire: string[] = []): Promise<TicketDuTelephone> {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return { etat: "injoignable" };
  }
  try {
    const hotes = await client.talk(["/ip/hotspot/host/print", `?mac-address=${mac}`]);
    if (hotes.length === 0) return { etat: "absent" };
    if (hotes.some((h) => h.authorized === "true")) return { etat: "deja_connecte" };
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
      (await premierBon(memoire.slice(0, 3)));

    for (const jours of [2, JOURNAL_JOURS]) {
      if (code) break;
      code = await premierBon(codesDuTelephone(await lireJournal(client, jours), mac));
    }
    if (code) {
      const { verdict, motDePasse } = await lireTicket(client, code, mac);
      return { etat: "trouve", code, motDePasse, bloque: verdict.etat === "a_liberer" || verdict.etat === "occupe" };
    }
    return { etat: vus.size > 0 ? "termine" : "aucun" };
  } catch (error) {
    console.warn("[noura:portail] téléphone", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable" };
  } finally {
    client.close();
  }
}
