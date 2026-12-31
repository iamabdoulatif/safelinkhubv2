// Ajoute la bulle Noura à la page de connexion que le routeur sert VRAIMENT,
// sans rien changer d'autre : pour les zones qui gardent leur propre page, ou
// dont le compte n'a aucun modèle à reposer (7 zones trouvées le 31/12/2026).
import { nouraInjection } from "@/lib/captive-templates/package-files";
import type { RouterOSClient } from "./client";

type Client = Pick<RouterOSClient, "talk">;
const DELAI_MS = 30_000;
const BLOC = 16_384;

/** La page avec la bulle avant </body>, ou null si elle l'a déjà ou n'a pas de </body>. */
export function pageAvecBulle(html: string, vars: { appUrl: string; slug: string; routerId: string }): string | null {
  const fin = html.toLowerCase().lastIndexOf("</body>");
  if (fin < 0 || html.includes("slh-noura")) return null;
  // Une page étrangère ne transmet pas l'adresse MAC : RouterOS remplace $(mac).
  const mac = html.includes("SLH_PORTAL") ? "" : `<script>window.SLH_PORTAL={mac:"$(mac)"};</script>\n`;
  return html.slice(0, fin) + mac + nouraInjection(vars) + html.slice(fin);
}

/** Lit un fichier entier. Refuse de rendre un texte qui ne ferait pas exactement la taille du fichier. */
async function lire(client: Client, nom: string): Promise<string | null> {
  const fiche = (await client.talk(["/file/print", "=.proplist=name,size", `?name=${nom}`], DELAI_MS)).find((f) => f.name);
  if (!fiche) return null;
  const taille = Number(fiche.size);
  let texte = "";
  for (let lu = 0; lu < taille; ) {
    let bloc = "";
    // Un caractère accentué coupé en fin de bloc se lit « \uFFFD » : on recule jusqu'à son début.
    for (let n = BLOC; n > BLOC - 4; n--) {
      const rep = await client.talk(["/file/read", `=file=${nom}`, `=offset=${lu}`, `=chunk-size=${n}`], DELAI_MS, true);
      bloc = rep.find((r) => r.data !== undefined)?.data ?? "";
      if (!bloc.endsWith("\uFFFD")) break;
    }
    if (!bloc) break;
    texte += bloc;
    lu += Buffer.byteLength(bloc);
  }
  if (Buffer.byteLength(texte) !== taille || texte.includes("\uFFFD")) throw new Error(`Lecture incomplète de ${nom}.`);
  return texte;
}

export type ResultatBulle = "ajoutee" | "deja-la" | "sans-page";

/**
 * Grave la bulle dans le login.html du hotspot actif. L'ancienne page est
 * d'abord copiée à côté et relue ; au moindre écart, elle est remise.
 */
export async function graverBulle(client: Client, vars: { appUrl: string; slug: string; routerId: string }): Promise<ResultatBulle> {
  const serveur = (await client.talk(["/ip/hotspot/print", "=.proplist=name,profile,disabled"], DELAI_MS)).find((s) => s.profile && s.disabled !== "true");
  if (!serveur) return "sans-page";
  const [profil] = await client.talk(["/ip/hotspot/profile/print", "=.proplist=html-directory,html-directory-override", `?name=${serveur.profile}`], DELAI_MS);
  const dossier = profil?.["html-directory-override"] || profil?.["html-directory"];
  if (!dossier) return "sans-page";

  let page = `${dossier}/login.html`;
  let avant = await lire(client, page);
  if (avant === null) avant = await lire(client, (page = `flash/${page}`));
  if (avant === null) return "sans-page";
  if (avant.includes("slh-noura")) return "deja-la";
  const apres = pageAvecBulle(avant, vars);
  if (!apres) return "sans-page";

  // Hors du dossier du hotspot, que les clients peuvent lire.
  const copie = `${page.startsWith("flash/") ? "flash/" : ""}slh-copie-login.html`;
  const ancienne = (await client.talk(["/file/print", "=.proplist=name", `?name=${copie}`], DELAI_MS)).some((f) => f.name);
  await client.talk(ancienne ? ["/file/set", `=numbers=${copie}`, `=contents=${avant}`] : ["/file/add", `=name=${copie}`, `=contents=${avant}`], DELAI_MS);
  if ((await lire(client, copie)) !== avant) throw new Error("La copie de la page est incomplète : page laissée telle quelle.");

  const ecrire = (contenu: string) => client.talk(["/file/set", `=numbers=${page}`, `=contents=${contenu}`], DELAI_MS);
  try {
    await ecrire(apres);
    if ((await lire(client, page)) === apres) return "ajoutee";
  } catch (err) {
    await ecrire(avant);
    throw err;
  }
  await ecrire(avant);
  throw new Error(`Écriture incomplète : ancienne page remise (copie : ${copie}).`);
}
