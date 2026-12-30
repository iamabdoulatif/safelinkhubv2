/**
 * « J'ai perdu mon ticket » : ce qu'on répond au client. Partagé par la page
 * « Déjà payé » et par Noura, pour qu'elles disent la même chose.
 */

export type Contacts = { whatsapp?: string; telephone?: string };

export type ReponseTicketPerdu = {
  found?: boolean;
  ready?: boolean;
  pendingPayment?: boolean;
  expired?: boolean;
  packageName?: string | null;
  code?: string;
  loginUrl?: string | null;
  envoye?: boolean;
  canal?: string;
  phone?: string;
  motif?: string;
  support?: Contacts;
  error?: string;
};

export function phraseContacts(c: Contacts | undefined): string {
  const voies = [c?.whatsapp && `WhatsApp ${c.whatsapp}`, c?.telephone && `téléphone ${c.telephone}`].filter(Boolean);
  return voies.length ? `Contactez le responsable du Wi-Fi : ${voies.join(" ou ")}.` : "Contactez le responsable du Wi-Fi ou votre vendeur.";
}

export function phraseTicketPerdu(r: ReponseTicketPerdu): { ok: boolean; texte: string } {
  const non = (texte: string) => ({ ok: false, texte });
  if (!r.found) {
    return non(
      "Je ne trouve pas d'achat en ligne récent avec ce numéro. Vérifiez le numéro et le pays. " +
        "Si vous l'avez acheté chez un vendeur, il n'est lié à aucun numéro : touchez « Chercher avec ce téléphone », ou « Demander au responsable ».",
    );
  }
  if (!r.ready) {
    return non(
      r.pendingPayment
        ? "Le paiement est encore en cours de confirmation. Patientez une minute, puis réessayez."
        : "J'ai trouvé une commande avec ce numéro, mais aucun ticket prêt. Si vous avez été débité, réessayez dans quelques minutes.",
    );
  }
  if (r.expired) return non("Votre dernier ticket est arrivé à la fin de sa durée. Il faut un nouveau forfait.");
  if (r.envoye) {
    return { ok: true, texte: `Votre code vient de partir par ${r.canal ?? "message"} au numéro de l'achat (${r.phone ?? "•••"}). Il arrive en général en moins d'une minute.` };
  }
  if (r.motif === "trop") return non("Ce code a déjà été envoyé plusieurs fois à ce numéro. Regardez vos messages, ou réessayez dans une heure.");
  return non(
    `J'ai retrouvé votre achat, mais ${r.motif === "aucun_canal" ? "l'envoi de messages n'est pas activé sur ce Wi-Fi" : "le message n'a pas pu partir"}. ${phraseContacts(r.support)}`,
  );
}

/** L'identifiant de commande, quand le client arrive de NOS pages de paiement. */
export function commandeDuReferent(referent: string): string {
  return /\/portal\/(?:pay|paid)\?(?:[^#]*&)?orderId=([0-9a-f-]{36})(?:[&#]|$)/i.exec(referent)?.[1] ?? "";
}

export type Demande = "perdu" | "oublie" | "deconnecte" | "bloque" | "valable" | "responsable" | "proteger";

/** Dit ou écrit : la phrase désigne-t-elle un des boutons ? Sinon, le modèle répond. */
export function lireDemande(texte: string): Demande | null {
  const t = texte.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const change = /\b(adresse|mac)\b.*(a|est|vient de) change/.test(t);
  const revenu = /(revenu|retour|sorti|quitte).*(wi-?fi|connect|reconnai|internet|marche|passe)/.test(t);
  if (change || (revenu && /plus|pas|refus/.test(t))) return "bloque";
  if (/proteg|securis|garder mon (ticket|code)/.test(t) && !/mot de passe/.test(t)) return "proteger";
  // « Déconnecté », avant le reste : la phrase ne parle pas toujours de ticket.
  if (/deconnect|(connexion|internet|wi-?fi|reseau).{0,20}(coupe|arrete|parti|saute|tombe)|(coupe|sorti|ejecte|vire).{0,15}(du|le) (wi-?fi|reseau)/.test(t) && !/achet|comment (se |me )?deconnect/.test(t)) return "deconnecte";
  if (/(souviens?|rappelle?).{0,12}(plus|pas)|(plus|pas).{0,12}(souvenir|rappeler)|oubli/.test(t) && /ticket|code|voucher/.test(t)) return "oublie";
  if (!/ticket|code|forfait|voucher|pass\b/.test(t) || /achet|acquer|combien|prix|cout/.test(t)) return null;
  if (/perdu|retrouv|egar|vole|pas (re)?cu|plus mon/.test(t)) return "perdu";
  if (/bloqu|verrou|(marche|passe|fonctionne|connecte|accepte)( plus| pas)|refus|deja utilise|autre (telephone|appareil|personne)|quelqu.?un|attache/.test(t)) return "bloque";
  if (/valable|valide|expir|encore bon|est bon|fini|termine|jusqu|reste/.test(t)) return "valable";
  return null;
}

/** Ni un compte d'itinérance (nommé d'après une MAC), ni un accès de paiement. */
export const estUnTicket = (nom: string | undefined): nom is string =>
  /^[A-Za-z0-9._-]{3,32}$/.test(nom ?? "") && !/^pay-[0-9a-f]{12}$/i.test(nom ?? "");
