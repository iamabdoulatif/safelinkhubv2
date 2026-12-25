import { connectToRouter } from "@/lib/mikrotik/router-sync";
import type { routers } from "@/lib/db/schema";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { codesDuTelephone, derniersJours, estUnTicket, jugerTicket, phraseValable, type EtatTicket } from "./ticket-bloque";

type Client = Awaited<ReturnType<typeof connectToRouter>>;

async function lireTicket(client: Client, code: string, mac: string) {
  const [user] = await client.talk(["/ip/hotspot/user/print", `?name=${code}`]);
  const sessions = await client.talk(["/ip/hotspot/active/print", `?user=${code}`]);
  const [horloge] = await client.talk(["/system/clock/print"]);
  const [profil] = user ? await client.talk(["/ip/hotspot/user/profile/print", `?name=${user.profile ?? "default"}`]) : [];
  const limite = profil?.["shared-users"] ?? "1";
  const verdict = jugerTicket({ user, sessions, horloge, mac, partage: limite === "unlimited" ? 0 : Number(limite) || 1 });
  return { verdict, commentaire: user?.comment ?? "" };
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

/** Vérifie UN ticket sur SON routeur et le détache de l'ancien téléphone. */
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
    const { verdict } = await lireTicket(client, code, mac);
    if (verdict.etat !== "a_liberer") return verdict.etat;

    // Deux personnes qui se passent le même ticket ne doivent pas s'en servir
    // comme d'un interrupteur.
    if (!(await enforcePublicSubmissionRateLimit("portal_liberer", `${router.id}:${code}`)).allowed) return "trop";

    // Le cookie d'abord : l'ancien téléphone reviendrait tout seul avec.
    for (const c of await client.talk(["/ip/hotspot/cookie/print", `?user=${code}`])) {
      if (c[".id"]) await client.talk(["/ip/hotspot/cookie/remove", `=.id=${c[".id"]}`]);
    }
    for (const id of verdict.sessions) await client.talk(["/ip/hotspot/active/remove", `=.id=${id}`]);
    if (verdict.delierMac) {
      // Seule écriture acceptée pour vider le champ (vide et « unset » refusés).
      await client.talk(["/ip/hotspot/user/set", `=.id=${verdict.id}`, "=mac-address=00:00:00:00:00:00"]);
    }
    return "libere";
  } catch (error) {
    console.warn("[noura:portail] ticket", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return "injoignable";
  } finally {
    client.close();
  }
}

export type TicketDuTelephone = { etat: "trouve"; code: string } | { etat: "deja_connecte" | "termine" | "aucun" | "absent" | "injoignable" };

/** Un ticket de revendeur dure un mois au plus. */
const JOURNAL_JOURS = 31;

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

    // Puis le journal, borné par jour : en entier, il prend jusqu'à 45 s.
    for (const jours of [2, JOURNAL_JOURS]) {
      if (code) break;
      const dates = derniersJours(new Date(), jours);
      const lignes = await client.talk(
        ["/system/script/print", "=.proplist=name", ...dates.map((d) => `?source=${d}`), `?#${"|".repeat(dates.length - 1)}`],
        20_000,
      );
      code = await premierBon(codesDuTelephone(lignes.map((l) => l.name), mac));
    }
    if (code) return { etat: "trouve", code };
    return { etat: vus.size > 0 ? "termine" : "aucun" };
  } catch (error) {
    console.warn("[noura:portail] téléphone", { routerId: router.id, error: error instanceof Error ? error.message : "?" });
    return { etat: "injoignable" };
  } finally {
    client.close();
  }
}
