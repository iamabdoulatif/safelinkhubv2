import type { AssistantUiLocale } from "./support-chat-ui";

/* Textes de la voix, des photos et des cartes : à part de support-chat-ui.ts,
   que le bouton du layout racine embarque sur toutes les pages. */
export const VOIX_UI = {
  fr: {
    parler: "Dicter la question",
    envoyerVoix: "Envoyer le message vocal",
    annuler: "Annuler l'enregistrement",
    ecoute: "Je vous écoute…",
    ecouteAide: "Parlez. Je réponds dès que vous vous taisez.",
    transcription: "J'écris ce que vous avez dit",
    parle: "Noura vous répond",
    pause: "Micro en pause",
    pauseAide: "Touchez le micro pour reprendre.",
    reprendre: "Reprendre la conversation",
    interrompre: "Interrompre Noura et parler",
    deplacer: "Déplacer la fenêtre : tirez-la, touchez pour changer de côté, ou utilisez les flèches",
    mainsLibresOn: "Passer en conversation vocale",
    mainsLibresOff: "Couper la conversation vocale",
    reflechit: "Noura réfléchit",
    salut: "Akwaba !",
    plusLa: "Ces cases ne sont plus à l'écran : rien n'a été rempli.",
    refuse: "Micro refusé. Autorisez-le pour safelinkhub.io dans les réglages du navigateur, ou écrivez.",
    absent: "Aucun micro trouvé sur cet appareil.",
    panne: "La voix est indisponible pour le moment. Écrivez votre question.",
    lire: "Écouter la réponse",
    taire: "Arrêter la lecture",
    photo: "Joindre une photo ou une capture",
    retirer: "Retirer la photo",
    photoJointe: "Photo jointe à la question",
    photoSeule: "Regardez cette photo et dites-moi ce qui ne va pas.",
    photoIllisible: "Cette image ne s'ouvre pas. Essayez une photo JPEG ou PNG.",
    laPage: "la page indiquée",
  },
  en: {
    parler: "Dictate the question",
    envoyerVoix: "Send the voice message",
    annuler: "Cancel recording",
    ecoute: "Listening…",
    ecouteAide: "Speak. I answer as soon as you stop.",
    transcription: "Writing down what you said",
    parle: "Noura is answering",
    pause: "Microphone paused",
    pauseAide: "Tap the microphone to resume.",
    reprendre: "Resume the conversation",
    interrompre: "Interrupt Noura and speak",
    deplacer: "Move the window: drag it, tap to switch sides, or use the arrow keys",
    mainsLibresOn: "Switch to voice conversation",
    mainsLibresOff: "Turn voice conversation off",
    reflechit: "Noura is thinking",
    salut: "Akwaba!",
    plusLa: "This form is no longer on screen: nothing was filled in.",
    refuse: "Microphone blocked. Allow it for safelinkhub.io in your browser settings, or type.",
    absent: "No microphone found on this device.",
    panne: "Voice is unavailable right now. Type your question.",
    lire: "Listen to the answer",
    taire: "Stop reading",
    photo: "Attach a photo or screenshot",
    retirer: "Remove the photo",
    photoJointe: "Photo attached to the question",
    photoSeule: "Look at this photo and tell me what is wrong.",
    photoIllisible: "This image cannot be opened. Try a JPEG or PNG photo.",
    laPage: "the page shown",
  },
} as const;

const ETAPES: Record<string, Record<AssistantUiLocale, string>> = {
  etat_routeurs: { fr: "Je regarde l'état des routeurs", en: "Checking the routers" },
  diagnostic_routeur: { fr: "Bilan de santé en direct", en: "Running a live health check" },
  observer_routeur: { fr: "Je lis le routeur en direct", en: "Reading the router live" },
  diagnostic_ticket: { fr: "Je teste le ticket et le portail", en: "Testing the ticket and portal" },
  acces_routeur: { fr: "Je prépare l'accès", en: "Preparing the access" },
  proposer_correctif: { fr: "Je prépare le correctif", en: "Preparing the fix" },
  ventes_portail: { fr: "Je regarde les commandes du portail", en: "Checking the portal orders" },
  revenus_zones: { fr: "Je fais le point des revenus", en: "Adding up the revenue" },
  mes_demandes: { fr: "Je regarde vos demandes", en: "Checking your requests" },
  rechercher_aide: { fr: "Je cherche dans les cours", en: "Searching the guides" },
  signaler_probleme: { fr: "Je transmets à l'équipe", en: "Passing it on to the team" },
  remplir_formulaire: { fr: "Je remplis les cases", en: "Filling in the form" },
};
/** Lectures en direct, plusieurs secondes : Noura les annonce à voix haute, pour ne pas laisser un blanc. */
export const LENTES = new Set(["diagnostic_routeur", "observer_routeur", "diagnostic_ticket", "revenus_zones"]);

/** Ce que l'agent est en train de faire, dit en clair. */
export function etapeAgent(locale: AssistantUiLocale, fonction?: string, routeur?: string): string {
  const texte = (fonction && ETAPES[fonction]?.[locale]) || (locale === "en" ? "Thinking" : "Je réfléchis");
  return `${texte}${routeur ? ` · ${routeur}` : ""}`;
}

/** Une réponse écrite, rendue prononçable : une phrase par morceau. */
export function phrases(texte: string, laPage: string): string[] {
  return texte
    .replace(/https?:\/\/\S+/g, laPage)
    .replace(/(^|[\s(])\/(?:admin|vpn|services|formations|blog|contact)[\w/-]*/g, `$1${laPage}`)
    .replace(/[*`#_]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\bF\s?CFA\b/g, "francs CFA")
    // Chrome s'arrête au bout de 15 s d'une même phrase lue : on la coupe aux points.
    .replace(/([.!?:;])\s+/g, "$1\n")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => /[\p{L}\p{N}]/u.test(p));
}

/**
 * Les phrases, réunies en prises de parole : une demande de voix chacune. La
 * première reste seule, pour que Noura commence à parler au plus vite.
 */
export function blocs(lues: string[], max = 280): string[] {
  const sortie: string[] = [];
  for (const phrase of lues.flatMap((p) => p.match(/.{1,380}(?=\s|$)|.{1,380}/g) ?? [])) {
    const dernier = sortie.length - 1;
    if (dernier > 0 && sortie[dernier].length + phrase.length < max) sortie[dernier] += ` ${phrase.trim()}`;
    else sortie.push(phrase.trim());
  }
  return sortie;
}

/**
 * Fin de parole, d'après le niveau sonore lu toutes les `pas` millisecondes. Le
 * seuil suit le bruit ambiant (le creux des trois dernières secondes) : un
 * ventilateur n'est pas une voix, et une voix a toujours des creux.
 */
export function guetteur({ silence = 1500, attente = 12_000, pas = 50 } = {}) {
  const recents: number[] = [];
  let voix = 0;
  let muet = 0;
  let total = 0;
  return (niveau: number): "attend" | "parle" | "fini" | "personne" => {
    recents.push(niveau);
    if (recents.length > 3000 / pas) recents.shift();
    // Le dixième le plus bas, pas le minimum : un seul creux ne dit pas le bruit de la pièce.
    const ambiant = [...recents].sort((a, b) => a - b)[Math.floor(recents.length / 10)];
    const seuil = Math.min(Math.max(0.012, ambiant * 3), 0.06);
    total += pas;
    if (niveau > seuil) {
      voix += pas;
      muet = 0;
    } else muet += pas;
    if (voix >= 200) return muet >= silence ? "fini" : "parle";
    if (muet >= 600) voix = 0; // un choc, une porte : pas une phrase
    return total >= attente ? "personne" : "attend";
  };
}
