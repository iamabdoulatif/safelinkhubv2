import { prononcer } from "@/lib/ai/prononciation";
import type { RouterCard } from "@/lib/ai/agent-card";
import { ROUTER_FIXES, type RouterFixKind } from "@/lib/mikrotik/router-fixes";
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
    parleAide: "Parlez, ou dites « stop » : je m'arrête.",
    repeter: ["Pardon, je n'ai pas bien entendu. Vous pouvez répéter ?", "Excusez-moi, je n'ai toujours pas compris. Redites-le doucement, plus près du micro."],
    adieu: "D'accord, on s'arrête là. Merci pour ce moment, et à très bientôt.",
    silence: "Je me tais. Reprenez quand vous voulez.",
    pause: "Micro en pause",
    pauseAide: "Touchez le micro pour reprendre.",
    reprendre: "Reprendre la conversation",
    interrompre: "Interrompre Noura et parler",
    deplacer: "Déplacer la fenêtre : tirez-la, touchez pour changer de côté, ou utilisez les flèches",
    mainsLibresOn: "Passer en conversation vocale",
    mainsLibresOff: "Couper la conversation vocale",
    reflechit: "Noura réfléchit",
    salut: "Akwaba ! Je suis Noura.",
    presentation: "Je suis Noura, votre assistante de dépannage SafeLinkHub. Je vous accompagne pour régler vos difficultés et les pannes de toutes vos zones Wi-Fi. Merci de votre confiance : rien ne change sans votre accord.",
    plusLa: "Ces cases ne sont plus à l'écran : rien n'a été rempli.",
    refuse: "Micro refusé. Autorisez-le pour safelinkhub.io dans les réglages du navigateur, ou écrivez.",
    absent: "Aucun micro trouvé sur cet appareil.",
    panne: "La voix est indisponible pour le moment. Écrivez votre question.",
    lire: "Écouter la réponse",
    taire: "Arrêter la lecture",
    photo: "Joindre une photo ou un document",
    retirer: "Retirer la photo",
    photoJointe: "Photo jointe à la question",
    photoSeule: "Regardez cette photo et dites-moi ce qui ne va pas.",
    docSeul: "Lisez ce document et dites-moi l'essentiel.",
    docLecture: (nom: string) => `Je lis ${nom}…`,
    docCoupe: "Document long : seul le début est lu.",
    docRetirer: "Retirer le document",
    docIllisible: "Ce document n'a pas pu être lu. Réessayez.",
    photoIllisible: "Cette image ne s'ouvre pas. Essayez une photo JPEG ou PNG.",
    laPage: "la page indiquée",
    autreLangue: "Reprendre en anglais",
    demandeAutreLangue: "Reprends ta dernière réponse en anglais.",
    oublier: "Effacer sa mémoire",
    oublierSur: "Noura garde vos échanges 90 jours pour pouvoir y revenir. Tout effacer ? C'est définitif.",
    oubliee: "C'est effacé : j'ai oublié tous nos échanges.",
    oublierRate: "La mémoire n'a pas pu être effacée. Réessayez.",
    reduire: "Réduire Noura",
    agrandir: "Agrandir la conversation",
    taille: "Changer la taille : tirez ce coin ou utilisez les flèches, double-clic pour revenir à la taille d'office",
    touchez: "Touchez le micro pour me parler.",
    confirmer: "Confirmer",
    vueOn: "Montrer avec la caméra",
    vueOff: "Fermer la caméra",
    vueApercu: "Ce que Noura voit par votre caméra",
    vueAide: "L'image part à l'IA avec chaque question. Cachez vos mots de passe.",
    vueQuestion: "Que voyez-vous ?",
    vueTourner: "Changer de caméra",
    vueOuverte: "La caméra est ouverte. Montrez-moi l'écran, les voyants, le câble ou l'étiquette, puis posez votre question.",
    vueFermee: "La caméra est fermée.",
    vueRefus: "La caméra ne s'ouvre pas. Autorisez-la pour safelinkhub.io dans les réglages du navigateur, ou joignez une photo avec le trombone.",
    vueCoupee: "La caméra s'est arrêtée. Touchez son icône pour la rouvrir.",
    gestesOn: "Activer les gestes : la caméra s'allume, l'image reste sur votre appareil. 20 Mo à charger la première fois.",
    gestesOff: "Couper la caméra et les gestes",
    gestesCharge: "Je prépare la caméra…",
    gestesAide: "Pouce levé : confirmer. Main ouverte : arrêter.",
    gestesMini: "Caméra active",
    gestesRefus: "Caméra refusée. Autorisez-la pour safelinkhub.io dans les réglages du navigateur.",
    gestesPanne: "Les gestes ne marchent pas sur cet appareil. La voix et les boutons restent là.",
    arrete: "Je m'arrête. Rien de nouveau n'est lancé.",
    aConfirmer: "Accord reçu. Touchez maintenant « Confirmer » à l'écran : rien ne part avant.",
    redemarre: "Je lance le redémarrage",
    redemarreOrdre: (routeur: string) => `C'est compris, je redémarre ${routeur}. Le Wi-Fi est coupé 2 à 5 minutes.`,
    applique_fait: "C'est appliqué.",
    verifie: "Je relis le routeur dans quelques secondes pour vérifier.",
    demandeVerif: (label: string, routeur: string) => `Vérification automatique : le correctif « ${label} » vient d'être appliqué sur ${routeur}. Relis le routeur et dis-moi si c'est réparé.`,
    introuvable: (bouton: string, ailleurs: boolean) => `${ailleurs ? "La page est ouverte, mais je n'y vois pas" : "Je ne trouve plus"} « ${bouton} ». Demandez-moi « et maintenant ? » : je regarde ce que vous avez à l'écran.`,
    verifier: "Dites « vérifie » pour que je contrôle le résultat.",
    redemarrer: "Un redémarrage du routeur reste à faire, depuis sa fiche.",
  },
  en: {
    parler: "Dictate the question",
    envoyerVoix: "Send the voice message",
    annuler: "Cancel recording",
    ecoute: "Listening…",
    ecouteAide: "Speak. I answer as soon as you stop.",
    transcription: "Writing down what you said",
    parle: "Noura is answering",
    parleAide: "Speak, or say “stop”, and I will stop.",
    repeter: ["Sorry, I did not hear you well. Could you say it again?", "I am sorry, I still did not get it. Please say it slowly, closer to the microphone."],
    adieu: "All right, let us stop here. Thank you for this chat, and see you soon.",
    silence: "I will be quiet. Carry on whenever you like.",
    pause: "Microphone paused",
    pauseAide: "Tap the microphone to resume.",
    reprendre: "Resume the conversation",
    interrompre: "Interrupt Noura and speak",
    deplacer: "Move the window: drag it, tap to switch sides, or use the arrow keys",
    mainsLibresOn: "Switch to voice conversation",
    mainsLibresOff: "Turn voice conversation off",
    reflechit: "Noura is thinking",
    salut: "Akwaba! I'm Noura.",
    presentation: "I'm Noura, your SafeLinkHub troubleshooting assistant. I help you sort out any difficulty and any outage across your Wi-Fi zones. Thank you for your trust: nothing changes without your approval.",
    plusLa: "This form is no longer on screen: nothing was filled in.",
    refuse: "Microphone blocked. Allow it for safelinkhub.io in your browser settings, or type.",
    absent: "No microphone found on this device.",
    panne: "Voice is unavailable right now. Type your question.",
    lire: "Listen to the answer",
    taire: "Stop reading",
    photo: "Attach a photo or a document",
    retirer: "Remove the photo",
    photoJointe: "Photo attached to the question",
    photoSeule: "Look at this photo and tell me what is wrong.",
    docSeul: "Read this document and tell me the main points.",
    docLecture: (nom: string) => `Reading ${nom}…`,
    docCoupe: "Long document: only the beginning is read.",
    docRetirer: "Remove the document",
    docIllisible: "This document could not be read. Try again.",
    photoIllisible: "This image cannot be opened. Try a JPEG or PNG photo.",
    laPage: "the page shown",
    autreLangue: "Repeat in French",
    demandeAutreLangue: "Repeat your last answer in French.",
    oublier: "Clear her memory",
    oublierSur: "Noura keeps your chats for 90 days so she can come back to them. Clear everything? This cannot be undone.",
    oubliee: "Done: I have forgotten all our chats.",
    oublierRate: "The memory could not be cleared. Please try again.",
    reduire: "Minimise Noura",
    agrandir: "Expand the conversation",
    taille: "Resize: drag this corner or use the arrow keys, double-click for the default size",
    touchez: "Tap the microphone to talk to me.",
    confirmer: "Confirm",
    vueOn: "Show with the camera",
    vueOff: "Close the camera",
    vueApercu: "What Noura sees through your camera",
    vueAide: "The picture goes to the AI with each question. Hide your passwords.",
    vueQuestion: "What do you see?",
    vueTourner: "Switch camera",
    vueOuverte: "The camera is open. Show me the screen, the lights, the cable or the label, then ask your question.",
    vueFermee: "The camera is closed.",
    vueRefus: "The camera does not open. Allow it for safelinkhub.io in your browser settings, or attach a photo with the paper clip.",
    vueCoupee: "The camera stopped. Tap its icon to open it again.",
    gestesOn: "Turn gestures on: the camera starts, the picture stays on your device. 20 MB to load the first time.",
    gestesOff: "Turn the camera and gestures off",
    gestesCharge: "Getting the camera ready…",
    gestesAide: "Thumb up: confirm. Open hand: stop.",
    gestesMini: "Camera on",
    gestesRefus: "Camera blocked. Allow it for safelinkhub.io in your browser settings.",
    gestesPanne: "Gestures do not work on this device. Voice and buttons still do.",
    arrete: "Stopping. Nothing new is started.",
    aConfirmer: "Got it. Now tap “Confirmer” on screen: nothing starts before that.",
    redemarre: "Restarting the router",
    redemarreOrdre: (routeur: string) => `Understood, I am restarting ${routeur}. The Wi-Fi is down for 2 to 5 minutes.`,
    applique_fait: "It is applied.",
    verifie: "I will read the router again in a few seconds to check.",
    demandeVerif: (label: string, routeur: string) => `Automatic check: the fix “${label}” has just been applied to ${routeur}. Read the router again and tell me whether it is repaired.`,
    introuvable: (bouton: string, ailleurs: boolean) => `${ailleurs ? "The page is open, but I do not see" : "I can no longer find"} “${bouton}”. Ask me “what now?” and I will look at what is on your screen.`,
    verifier: "Say “check it” and I will verify the result.",
    redemarrer: "The router still needs a restart, from its page.",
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
  montrer_bouton: { fr: "Je repère le bouton", en: "Finding the button" },
  revenus_zones: { fr: "Je fais le point des revenus", en: "Adding up the revenue" },
  mes_demandes: { fr: "Je regarde vos demandes", en: "Checking your requests" },
  relire_memoire: { fr: "Je relis nos échanges", en: "Looking back at our chats" },
  apprendre: { fr: "Je le retiens", en: "Noting it down" },
  desapprendre: { fr: "Je l'oublie", en: "Forgetting it" },
  reconnaitre_modele: { fr: "Je compare aux photos officielles MikroTik", en: "Comparing with official MikroTik photos" },
  chercher_internet: { fr: "Je cherche sur internet", en: "Searching the web" },
  rechercher_aide: { fr: "Je cherche dans les cours", en: "Searching the guides" },
  signaler_probleme: { fr: "Je transmets à l'équipe", en: "Passing it on to the team" },
  remplir_formulaire: { fr: "Je remplis les cases", en: "Filling in the form" },
};
/** Lectures en direct, plusieurs secondes : Noura les annonce à voix haute, pour ne pas laisser un blanc. */
export const LENTES = new Set(["diagnostic_routeur", "observer_routeur", "diagnostic_ticket", "revenus_zones", "chercher_internet", "reconnaitre_modele"]);

/** Ce que l'agent est en train de faire, dit en clair. */
export function etapeAgent(locale: AssistantUiLocale, fonction?: string, routeur?: string): string {
  const texte = (fonction && ETAPES[fonction]?.[locale]) || (locale === "en" ? "Thinking" : "Je réfléchis");
  return `${texte}${routeur ? ` · ${routeur}` : ""}`;
}

/** Une réponse écrite, rendue prononçable : une phrase par morceau. */
export function phrases(texte: string, laPage: string): string[] {
  return prononcer(
    texte
    .replace(/\[([^\]\n]+)\]\([^()\s]+\)/g, "$1")
    .replace(/(?:https?:\/\/|\/\/|(?:www\.)?safelinkhub\s*(?:\.|\bpoint\b|\bdot\b)\s*(?:io|com)\b)[^\s)»]*/gi, laPage)
    .replace(/(^|[\s(«])\/(?:admin|auth|vpn|services|formations|blog|contact|en)\b[\w/-]*/gi, (_, before) => before + laPage)
    .replace(/[*`#_]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\bF\s?CFA\b/g, "francs CFA"),
  )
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
export function guetteur({ silence = 1500, attente = 12_000, pas = 50, plancher = 0.012 } = {}) {
  const recents: number[] = [];
  let voix = 0;
  let muet = 0;
  let total = 0;
  return (niveau: number): "attend" | "parle" | "fini" | "personne" => {
    recents.push(niveau);
    if (recents.length > 3000 / pas) recents.shift();
    // Le dixième le plus bas, pas le minimum : un seul creux ne dit pas le bruit de la pièce.
    const ambiant = [...recents].sort((a, b) => a - b)[Math.floor(recents.length / 10)];
    const seuil = Math.min(Math.max(plancher, ambiant * 3), 0.06);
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

/**
 * L'accord donné à la voix (ou écrit) remplace l'appui sur un bouton. Il est
 * reconnu ICI, mot pour mot, jamais par le modèle.
 */
const VERBES = {
  applique: /^(appliqu|apply)/,
  redemarre: /^(redemarr|reboot|restart)/,
  lance: /^(re)?(lanc|launch|start)/,
  continue: /^continu/,
  enregistre: /^(enregistr|save)/,
  genere: /^gener/,
  commence: /^(commenc|begin)/,
  connecte: /^connect/,
} as const;
export type Verbe = keyof typeof VERBES;
const DITS: Record<AssistantUiLocale, Record<Verbe, string>> = {
  fr: { applique: "oui, applique", redemarre: "oui, redémarre", lance: "oui, lance", continue: "oui, continue", enregistre: "oui, enregistre", genere: "oui, génère", commence: "oui, commence", connecte: "oui, connecte" },
  en: { applique: "yes, apply", redemarre: "yes, restart", lance: "yes, start", continue: "yes, continue", enregistre: "yes, save", genere: "yes, generate", commence: "yes, begin", connecte: "yes, connect" },
};
/** Un redémarrage se confirme par son nom ; tout autre correctif, par « applique ». */
export const verbeDe = (correctif: RouterFixKind): Verbe => (correctif === "redemarrage" ? "redemarre" : "applique");
/** Ce qu'il faut dire pour donner son accord. */
export const phraseAccord = (locale: AssistantUiLocale, verbe: Verbe) => DITS[locale][verbe];

/** Sans accent ni ponctuation, un seul espace entre les mots et un autour : on y cherche des mots entiers. */
const mots = (t: string) => ` ${t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
export const contient = (texte: string, passage: string) => mots(texte).includes(mots(passage));

/** Ce qui entoure un ordre sans rien y changer. */
const POLITESSES = / (s il (te|vous) plait|d accord|merci( beaucoup| bien)?|nou?rr?ah?|oui|bon|ok|okay|allez|maintenant|alors|donc|euh|please|thank you|thanks|now)(?= )/g;
const SE_TAIRE = /^((stop+(e|ez)?|silence|chut|pause|assez|ca suffit|tais toi|taisez vous|(arrete|arretez)( toi| vous)?|(arrete|arretez|cesse|cessez|stop) de parler|ne parlez? plus|(be )?quiet|stop talking|enough) )+$/;
const AU_REVOIR = /^((au revoir|a (demain|bientot|plus( tard)?|tout a l heure|la prochaine)|bonne (nuit|soiree|journee|fin de journee)|c est tout( pour (aujourd hui|ce soir|l instant|moi))?|(good ?)?bye|good night|see you( later| tomorrow)?|that s all( for today)?) )+$/;
const FINIR = /^(arret|stop|termin|fini|clo[rst]|coup|end$|finish)/;
const CONVERSATION = /^(discussions?|conversations?|conversion|echanges?|causerie|parler|ici|la|aujourd|here|today|chat|talking)$/;
const AUTOUR_FIN = new Set("on nous je tu vous toi s se va vais allons peut peux veux voudrais aimerais faut il la le les l notre nos cette cet ce pour par en de d a discussion discussions conversation conversations conversion echange echanges causerie parler ici aujourd hui ce jour soir instant moment c est tout ton votre aide the our this for here today let we us can i want to be chat talking tonight".split(" "));
/**
 * « Stop », « tais-toi » : elle se tait. « Arrêtons la discussion ici pour
 * aujourd'hui », « à demain » : elle prend congé. Reconnu ICI, sans passer par
 * le modèle, et seulement si la phrase ne dit rien d'autre : « arrête le
 * routeur » n'en est pas un.
 */
export function ordreArret(texte: string): "silence" | "fin" | null {
  if (texte.includes("?")) return null;
  const dit = `${mots(mots(texte).replace(POLITESSES, " ")).trim()} `;
  if (SE_TAIRE.test(dit)) return "silence";
  if (AU_REVOIR.test(dit)) return "fin";
  const liste = dit.trim().split(" ");
  return liste.some((m) => FINIR.test(m)) && liste.some((m) => CONVERSATION.test(m)) && liste.every((m) => FINIR.test(m) || AUTOUR_FIN.has(m)) ? "fin" : null;
}
/** Le même ordre, dit par-dessus sa voix : un reste de ce qu'elle disait peut le précéder. */
export const ordreCoupant = (texte: string) => ordreArret(texte) ?? ordreArret(texte.trim().split(/[.!…]\s+/).at(-1) ?? "");

const OUVRIR_VUE = /^(regardez? (ca|ceci|ici|(avec|par|dans) (la|ma|ta) camera)|(ouvre|ouvrez|allume|allumez|active|activez|mets|mettez) (la|ma|ta|votre) camera( et regardez?)?|look (at this|here|(through|with|at) (the|my) camera)|(open|turn on|start) (the|my|your) camera( and look)?)$/;
const FERMER_VUE = /^((ferme|fermez|eteins|eteignez|coupe|coupez|arrete|arretez) (la|ma|ta|votre) camera|(close|turn off|stop) (the|my|your) camera)$/;
/** « Regarde ça », « ferme la caméra » : reconnu ICI, et seulement si la phrase ne dit rien d'autre. */
export function ordreVue(texte: string): "ouvrir" | "fermer" | null {
  if (texte.includes("?")) return null;
  const dit = mots(mots(texte).replace(POLITESSES, " ")).trim();
  return OUVRIR_VUE.test(dit) ? "ouvrir" : FERMER_VUE.test(dit) ? "fermer" : null;
}

/** Rien d'exploitable : une hésitation, un mot en boucle, ou ce que les transcriptions inventent sur du bruit. */
export function malEntendu(texte: string): boolean {
  if (/sous-titr|amara\.org|merci d'avoir regard|abonnez-vous|thanks for watching/i.test(texte)) return true;
  const dits = mots(texte).trim().split(" ").filter((m) => m && !/^(e+u+h*|h+[ue]*m+|m+h*|a+h+|o+h+|uh+|um+)$/.test(m));
  return dits.length === 0 || (dits.length >= 5 && new Set(dits).size === 1);
}

/** Les seuls mots permis autour de l'accord. Tout autre (« pas », « attends », « quand »…) en fait une phrase ordinaire. */
const AUTOUR = new Set(
  mots("oui yes je j le la les l sur s il vous te plait merci noura maintenant tout de suite correctif reparation script commande reseau configuration installation auto setup autosetup complet hotspot routeur etape suivante modifications the it fix please now on setup").trim().split(" "),
);
/** « Oui » ET le verbe annoncé, sans rien d'autre. `nom` : le routeur visé, qu'on peut redire. */
export function accord(texte: string, verbe: Verbe, nom = ""): boolean {
  if (texte.includes("?")) return false;
  // « Oui, le routeur redémarre », « oui, il redémarre » : un constat, pas un ordre. Le verbe vient avant ce qu'il vise.
  if (verbe === "redemarre" && !/^ ((oui|yes|noura|merci|maintenant|please|s il (te|vous) plait) )*(redemarr|reboot|restart)/.test(mots(texte))) return false;
  const dits = mots(texte).trim().split(" ");
  const permis = new Set(mots(nom).trim().split(" "));
  return (
    dits.some((m) => m === "oui" || m === "yes") &&
    dits.some((m) => VERBES[verbe].test(m)) &&
    dits.every((m) => AUTOUR.has(m) || permis.has(m) || VERBES[verbe].test(m))
  );
}

/** Ce qui peut précéder « redémarre » dans un ordre ; « le routeur redémarre » est un constat. */
const ORDRE = /^ ((oui|yes|noura|allez|vas y|bon|ok|donc|alors|maintenant|merci|bonjour|please|s il (te|vous) plait) )*(((tu )?(peux|vas)( tu)?|(vous )?pouvez( vous)?|tu|fais|faites|il faut( que tu)?|je (veux|voudrais)( que tu)?|je te demande de|can you|i want you to) )?(redemarr|reboot|restart)/;
const DEMANDE = /^[^a-z]*(noura |s il te plait )*((tu )?peux( tu)?|(vous )?pouvez( vous)?|can you) /;
/** En plus d'AUTOUR ; aucun mot de temps, de doute ou de refus. */
const AUTOUR_ORDRE = new Set("noura allez vas y bon ok donc alors bonjour tu peux pouvez fais faites il faut que veux voudrais te demande de du la un une mon ma moi zone wifi wi fi mikrotik hspt vite directement immediatement can you i want to my router".split(" "));
/** Les mots qui ne distinguent pas une zone d'une autre. */
const COMMUNS = /^(hspt|hs|hotspot|wifi|wi|fi|zone|routeur|router|mikrotik)$/;
/**
 * « Redémarre GARE », dit à la voix : l'ordre se suffit, sans « oui » ensuite.
 * Reconnu ICI, jamais par le modèle, et seulement si la phrase ne dit rien
 * d'autre et nomme CE routeur (ou s'il n'y a pas de doute : `seul`). Au moindre
 * écart, la confirmation habituelle. `avant` : l'ordre resté sans nom, quand
 * Noura a demandé lequel.
 */
export function ordreRedemarrage(texte: string, nom: string, { seul = false, avant = "" } = {}): boolean {
  const du = mots(nom).trim().split(" ").filter(Boolean);
  const propres = du.filter((m) => !COMMUNS.test(m));
  const attendus = propres.length ? propres : du;
  const valable = (dit: string, brut: string) => {
    if (brut.includes("?") && !DEMANDE.test(dit.trimStart())) return false;
    const dits = dit.trim().split(" ");
    return (
      ORDRE.test(dit) &&
      dits.every((m) => AUTOUR.has(m) || AUTOUR_ORDRE.has(m) || du.includes(m) || VERBES.redemarre.test(m)) &&
      (attendus.every((m) => dits.includes(m)) || (seul && !propres.some((m) => dits.includes(m))))
    );
  };
  if (valable(mots(texte), texte)) return true;
  const reponse = mots(texte).trim().split(" ");
  return Boolean(avant) && !texte.includes("?") && attendus.every((m) => reponse.includes(m)) && valable(mots(`${avant} ${texte}`), avant);
}

/**
 * Ce que l'accord va déclencher, dit AVANT de l'attendre. La phrase à prononcer
 * n'est jamais la fin de l'annonce : le micro se rouvre juste après, et un
 * haut-parleur en retard la lui ferait entendre.
 */
export function annoncer(locale: AssistantUiLocale, quoi: string, verbe: Verbe): string {
  return locale === "en"
    ? `${quoi} Say “${phraseAccord(locale, verbe)}” to confirm, or tap the button on screen.`
    : `${quoi} Dites « ${phraseAccord(locale, verbe)} » pour confirmer, ou touchez le bouton à l'écran.`;
}
export function annonceCorrectif(locale: AssistantUiLocale, { correctif, routeur }: Extract<RouterCard, { type: "correctif" }>): string {
  const { label, effet } = ROUTER_FIXES[correctif];
  const quoi = `${label}, ${locale === "en" ? "on" : "sur"} ${routeur}. ${effet}`;
  const verbe = verbeDe(correctif);
  if (verbe === "redemarre") return annoncer(locale, quoi, verbe);
  return locale === "en"
    ? `${quoi} Say “${phraseAccord(locale, verbe)}”, then tap “Confirmer” on screen: nothing starts before that.`
    : `${quoi} Dites « ${phraseAccord(locale, verbe)} », puis touchez « Confirmer » à l'écran : rien ne part avant.`;
}

export type Geste = "pouce" | "main";
/** Le score qu'il faut : confirmer demande plus de certitude qu'arrêter. */
const GESTES: Record<string, [Geste, number]> = { Thumb_Up: ["pouce", 0.65], Open_Palm: ["main", 0.5] };
/**
 * Un geste ne compte que TENU : `tenue` millisecondes sans interruption, une
 * seule fois, puis il faut baisser la main. Une main qui passe ne dit rien.
 */
export function guetteurGestes(tenue = 900) {
  let vu: Geste | undefined;
  let depuis = 0;
  let rendu = false;
  return (nom: string | undefined, score: number, maintenant: number): Geste | null => {
    const [connu, seuil] = GESTES[nom ?? ""] ?? [undefined, 1];
    const geste = score >= seuil ? connu : undefined;
    if (geste !== vu) {
      vu = geste;
      depuis = maintenant;
      rendu = false;
    }
    if (!geste || rendu || maintenant - depuis < tenue) return null;
    rendu = true;
    return geste;
  };
}

/** « Bonjour ! Vos 3 routeurs… » → la présentation se glisse après le salut, qui peut porter un prénom. */
export const sePresenter = (accueil: string, presentation: string) => accueil.replace(/^([^!.?]*!) */, (salut) => `${salut.trim()} ${presentation} `).trim();

const MOTS = {
  fr: /(?<!\p{L})(le|les|des|est|une|vous|votre|dans|pour|avec|sur|pas|et|du)(?!\p{L})/giu,
  en: /(?<!\p{L})(the|is|are|your|you|and|of|to|with|for|in|not|it|this)(?!\p{L})/giu,
};
/** La langue d'une réponse, pour la lire avec la bonne voix ; dans le doute, celle de la page. */
export function langueDe(texte: string, page: AssistantUiLocale): AssistantUiLocale {
  const [fr, en] = [texte.match(MOTS.fr)?.length ?? 0, texte.match(MOTS.en)?.length ?? 0];
  return fr === en ? page : en > fr ? "en" : "fr";
}
