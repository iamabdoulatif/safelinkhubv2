/**
 * Rend cliquables les liens que l'assistant cite — et seulement ceux-là.
 *
 * Le modèle écrit du texte : « voyez /vpn pour les tarifs ». Laisser ce texte
 * brut oblige le visiteur à recopier l'adresse ; l'interpréter comme du HTML
 * ferait entrer dans la page ce qu'un modèle a produit, donc ce qu'un visiteur
 * peut lui faire produire. On découpe donc en JETONS, et le composant fabrique
 * des éléments React — jamais de HTML injecté.
 *
 * Seules deux formes deviennent des liens : un chemin interne du site, et une
 * URL https://safelinkhub.io. Une adresse externe reste du texte : l'assistant
 * n'a pas à envoyer qui que ce soit hors du domaine.
 */

export type AssistantToken =
  | { kind: "text"; value: string }
  | { kind: "link"; value: string; href: string };

/* Seules les rubriques qui existent : une commande RouterOS (« /ip/hotspot »,
   « /system/reboot ») a la même forme qu'un chemin, et devenait un lien mort. */
export const OFFICIAL_SITE = "https://safelinkhub.io";
const MOTIF =
  /https:\/\/(?:www\.)?safelinkhub\.io[^\s<>()"'\x60*«»]*|\/(?:admin|auth|vpn|services|formations|blog|contact|en)(?![a-z0-9_-])[a-z0-9/-]*/gi;

// Ne réécrire que les rubriques publiques connues, sans paramètre ni redirection.
// Le domaine doit être entier. Ni sous-domaine arbitraire, ni port, ni identifiant.
const PUBLIC_DESTINATION =
  /(^|[\s([<«“"’'\x60*])((?:(?:https?:)?\/\/)?(?:www\.)?safelinkhub\.(?:io|com))?(\/(?:(?:en\/)?(?:services|vpn|formations|blog|contact)|en|auth\/(?:login|register))\/?|\/)?(?=$|[\s)>\]»”"'\x60*]|[.,;:!?]+(?=$|[\s)>\]»”"'\x60*]))/gi;

export function officialDestinations(text: string): string {
  return text.replace(PUBLIC_DESTINATION, (match, before, host, path) =>
    host || (path && path !== "/") ? before + OFFICIAL_SITE + (path || "").toLowerCase() : match,
  );
}

/** Conserver le mot en cours jusqu'à la prochaine séparation, même entre deux événements SSE. */
export function officialStream(source: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = "";
  return source.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      pending += decoder.decode(chunk, { stream: true });
      let end = pending.length;
      while (end && !/\s/u.test(pending[end - 1])) end--;
      if (end > 0) {
        controller.enqueue(encoder.encode(officialDestinations(pending.slice(0, end))));
        pending = pending.slice(end);
      }
      if (pending.length > 8192) throw new Error("Mot trop long");
    },
    flush(controller) {
      controller.enqueue(encoder.encode(officialDestinations(pending + decoder.decode())));
    },
  }));
}

/** Ponctuation de fin de phrase collée au lien — elle n'en fait pas partie. */
function ebarbe(brut: string): { lien: string; reste: string } {
  const nettoye = brut.replace(/[.,;:!?)\]]+$/u, "");
  return { lien: nettoye, reste: brut.slice(nettoye.length) };
}

export function tokenizeAssistantText(texte: string): AssistantToken[] {
  const jetons: AssistantToken[] = [];
  let curseur = 0;

  for (const trouve of texte.matchAll(MOTIF)) {
    const debut = trouve.index ?? 0;
    /* Le chemin interne doit COMMENCER un mot : sans cette garde, « /vpn » de
       https://evil.example/vpn devenait un lien vers notre propre site. Testé
       ici et non par (?<=…), qui empêche Safari < 16.4 de lire tout le fichier. */
    if (debut > 0 && !/[\s(«“"’'<]/.test(texte[debut - 1])) continue;
    if (debut > curseur) jetons.push({ kind: "text", value: texte.slice(curseur, debut) });

    const { lien, reste } = ebarbe(trouve[0]);
    const interne = lien.startsWith("/");
    const officiel = /^https:\/\/(?:www\.)?safelinkhub\.io(?:[/?#]|$)/i.test(lien) && !lien.includes("\\");
    if (lien.length > 1 && (interne || officiel)) {
      jetons.push({ kind: "link", value: lien, href: lien });
    } else {
      jetons.push({ kind: "text", value: lien });
    }
    if (reste) jetons.push({ kind: "text", value: reste });
    curseur = debut + trouve[0].length;
  }

  if (curseur < texte.length) jetons.push({ kind: "text", value: texte.slice(curseur) });
  return jetons;
}

export type AssistantBlock =
  | { kind: "p"; text: string }
  | { kind: "title"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; start: number; items: string[] };

/**
 * Découpe la réponse en paragraphes et en listes.
 *
 * Le modèle a pour consigne d'écrire sans Markdown, et en écrit quand même de
 * temps en temps : « ## », « - » et « 1. » s'affichaient tels quels. On lit la
 * poignée de formes qu'il emploie ; le reste demeure du texte.
 */
export function parseAssistantBlocks(texte: string): AssistantBlock[] {
  const blocs: AssistantBlock[] = [];
  let coupe = true; // une ligne vide vient de passer : le paragraphe est clos

  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trim();
    const dernier = blocs[blocs.length - 1];
    const liste = dernier?.kind === "ul" || dernier?.kind === "ol" ? dernier : null;

    if (!ligne) {
      coupe = true;
      continue;
    }
    // Filets « --- » et séparateurs de tableau « |---|---| ».
    if (/^[-*_|: ]{3,}$/.test(ligne)) continue;

    const titre = ligne.match(/^#{1,6}\s+(.+)$/);
    const numero = ligne.match(/^(\d{1,3})[.)]\s+(.+)$/);
    const puce = ligne.match(/^[-*•]\s+(.+)$/);

    if (titre) {
      blocs.push({ kind: "title", text: titre[1] });
    } else if (liste && /^\s{2,}/.test(brute)) {
      // Sous-puce ou suite d'une étape : elle reste dans son étape.
      liste.items[liste.items.length - 1] += `\n${puce ? `• ${puce[1]}` : ligne}`;
    } else if (numero) {
      // Des étapes séparées par une ligne vide forment UNE liste.
      const n = Number(numero[1]);
      if (dernier?.kind === "ol" && n === dernier.start + dernier.items.length) dernier.items.push(numero[2]);
      else blocs.push({ kind: "ol", start: n, items: [numero[2]] });
    } else if (puce) {
      if (dernier?.kind === "ul") dernier.items.push(puce[1]);
      else blocs.push({ kind: "ul", items: [puce[1]] });
    } else {
      const contenu = ligne.startsWith("|") ? ligne.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).join(" · ") : ligne;
      if (dernier?.kind === "p" && !coupe) dernier.text += `\n${contenu}`;
      else blocs.push({ kind: "p", text: contenu });
    }
    coupe = false;
  }
  return blocs;
}

export type AssistantInline = AssistantToken & { style?: "bold" | "code" };

const STYLE = /\*\*(.+?)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\(([^()\s]+)\)/g;

/** Gras, code et liens d'une ligne. Un lien nommé passe par le même tri que les autres. */
export function tokenizeAssistantInline(texte: string): AssistantInline[] {
  const jetons: AssistantInline[] = [];
  let curseur = 0;
  for (const m of texte.matchAll(STYLE)) {
    jetons.push(...tokenizeAssistantText(texte.slice(curseur, m.index)));
    const [brut, gras, code, nom, adresse] = m;
    if (gras !== undefined) jetons.push(...tokenizeAssistantText(gras).map((j) => ({ ...j, style: "bold" as const })));
    else if (code !== undefined) jetons.push(...tokenizeAssistantText(code).map((j) => ({ ...j, style: "code" as const })));
    else {
      const cible = tokenizeAssistantText(adresse);
      jetons.push(cible.length === 1 && cible[0].kind === "link" ? { ...cible[0], value: nom } : { kind: "text", value: nom });
    }
    curseur = m.index + brut.length;
  }
  jetons.push(...tokenizeAssistantText(texte.slice(curseur)));
  return jetons;
}
