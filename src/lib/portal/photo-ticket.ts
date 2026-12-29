/**
 * Ce que Noura tire d'une photo prise au portail. PUR et sans secret : partagé
 * par la page (QR lu dans le téléphone) et par le serveur (réponse du modèle).
 */
import { estUnTicket } from "./ticket-perdu";

export type PhotoLue = { code: string } | { texte: string };

const FLOU = "Je n'arrive pas à lire cette photo. Reprenez-la de plus près, bien à plat et à la lumière, ou tapez le code.";
const PLUSIEURS = "Je vois plusieurs tickets. Photographiez-en un seul, de près.";

/** QR d'un ticket : le code seul (SafeLinkHub) ou l'adresse de connexion (MikHmon). "" si c'est autre chose. */
export function codeDuQr(brut: string): string {
  const texte = brut.trim();
  let code = texte;
  if (/^https?:\/\//i.test(texte)) {
    try {
      code = new URL(texte).searchParams.get("username") ?? "";
    } catch {
      return "";
    }
  }
  return estUnTicket(code) ? code : "";
}

/** La réponse du modèle est une donnée : code vérifié dans sa forme, texte borné et sans lien. */
export function lirePhoto(brut: string): PhotoLue {
  let lu: { genre?: unknown; codes?: unknown; reponse?: unknown };
  try {
    lu = (JSON.parse(brut) ?? {}) as typeof lu;
  } catch {
    return { texte: FLOU };
  }
  if (lu.genre === "ticket") {
    const codes = [...new Set((Array.isArray(lu.codes) ? lu.codes : []).map((c) => String(c).replace(/\s+/g, "")).filter(estUnTicket))];
    return codes.length === 1 ? { code: codes[0] } : { texte: codes.length ? PLUSIEURS : FLOU };
  }
  const reponse = typeof lu.reponse === "string" ? lu.reponse.replace(/\*\*|https?:\/\/\S+/g, "").trim().slice(0, 600) : "";
  return { texte: lu.genre === "autre" && reponse ? reponse : FLOU };
}
