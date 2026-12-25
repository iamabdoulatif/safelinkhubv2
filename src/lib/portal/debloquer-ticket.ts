import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { connectToRouter } from "@/lib/mikrotik/router-sync";
import { portalOrders, vouchers, type routers } from "@/lib/db/schema";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { codesDuTelephone, derniersJours, estUnTicket, jugerTicket, phraseValable, premierTelephone, retourDuClient, type EtatTicket } from "./ticket-bloque";

type Client = Awaited<ReturnType<typeof connectToRouter>>;

/** Écrite par le routeur quand un ticket n'est attaché à aucun appareil. */
const MAC_VIDE = "00:00:00:00:00:00";

async function lireTicket(client: Client, code: string, mac: string) {
  const [user] = await client.talk(["/ip/hotspot/user/print", `?name=${code}`]);
  const sessions = await client.talk(["/ip/hotspot/active/print", `?user=${code}`]);
  const [horloge] = await client.talk(["/system/clock/print"]);
  const [profil] = user ? await client.talk(["/ip/hotspot/user/profile/print", `?name=${user.profile ?? "default"}`]) : [];
  const limite = profil?.["shared-users"] ?? "1";
  const verdict = jugerTicket({ user, sessions, horloge, mac, partage: limite === "unlimited" ? 0 : Number(limite) || 1 });
  const epingle = (user?.["mac-address"] ?? "").toUpperCase();
  return {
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

/** Lecture seule : ce ticket est-il valable ? Rien n'est changé sur le routeur. */
export async function verifierTicket(router: typeof routers.$inferSelect, code: string, mac: string) {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return phraseValable("injoignable");
  }
  try {
    const { verdict, commentaire } = await lireTicket(client, code, mac);
    return phraseValable(verdict.etat, commentaire);
  } catch {
    return phraseValable("injoignable");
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
  code: string,
  mac: string,
): Promise<EtatTicket> {
  let client: Client;
  try {
    client = await connectToRouter(router, 8000, 1);
  } catch {
    return "injoignable";
  }
  try {
    const { verdict, epingle, connectes } = await lireTicket(client, code, mac);
    if (verdict.etat !== "a_liberer" && verdict.etat !== "occupe") return verdict.etat;

    // Une adresse recopiée depuis internet ne déconnecte personne.
    if (!mac || (await client.talk(["/ip/hotspot/host/print", `?mac-address=${mac}`])).length === 0) return "absent";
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
      if (!retour) return premier ? "pas_premier" : "premier_inconnu";
    }

    // Deux fois par jour : deux personnes qui se passent le même ticket ne
    // doivent pas s'en servir comme d'un interrupteur.
    if (!(await enforcePublicSubmissionRateLimit("portal_liberer", `${router.id}:${code}`)).allowed) return "trop";

    // Le cookie d'abord : l'ancien téléphone reviendrait tout seul avec.
    for (const c of await client.talk(["/ip/hotspot/cookie/print", `?user=${code}`])) {
      if (c[".id"]) await client.talk(["/ip/hotspot/cookie/remove", `=.id=${c[".id"]}`]);
    }
    for (const id of verdict.sessions) await client.talk(["/ip/hotspot/active/remove", `=.id=${id}`]);
    if (verdict.delierMac) {
      // Seule écriture acceptée pour vider le champ (vide et « unset » refusés).
      await client.talk(["/ip/hotspot/user/set", `=.id=${verdict.id}`, `=mac-address=${MAC_VIDE}`]);
    }
    return retour ? "libere_retour" : "libere";
  } catch (error) {
    console.warn("[noura:portail] ticket", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return "injoignable";
  } finally {
    client.close();
  }
}

/** `bloque` : retrouvé, mais un autre appareil l'occupe ou le retient. */
export type TicketDuTelephone = { etat: "trouve"; code: string; bloque: boolean } | { etat: "deja_connecte" | "termine" | "aucun" | "absent" | "injoignable" };

/**
 * Le dernier ticket encore bon utilisé par CE téléphone, acheté en ligne ou chez
 * un revendeur. Rien ne lie un ticket papier à un numéro : le lien, c'est
 * l'appareil. Il doit donc être sur le Wi-Fi de ce routeur, non connecté : une
 * adresse recopiée depuis internet n'ouvre rien.
 */
export async function ticketDuTelephone(router: typeof routers.$inferSelect, mac: string): Promise<TicketDuTelephone> {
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
        if (etat === "valide" || etat === "a_liberer") return code;
      }
      return null;
    };

    // Lectures immédiates d'abord : le cookie du téléphone, puis le ticket épinglé à lui.
    const cookies = await client.talk(["/ip/hotspot/cookie/print", `?mac-address=${mac}`]);
    const epingles = await client.talk(["/ip/hotspot/user/print", "=.proplist=name", `?mac-address=${mac}`]);
    let code = await premierBon([...cookies.map((c) => c.user), ...epingles.map((u) => u.name)]);

    for (const jours of [2, JOURNAL_JOURS]) {
      if (code) break;
      code = await premierBon(codesDuTelephone(await lireJournal(client, jours), mac));
    }
    if (code) return { etat: "trouve", code, bloque: (await lireTicket(client, code, mac)).verdict.etat !== "valide" };
    return { etat: vus.size > 0 ? "termine" : "aucun" };
  } catch (error) {
    console.warn("[noura:portail] téléphone", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable" };
  } finally {
    client.close();
  }
}
