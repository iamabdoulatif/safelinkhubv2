/**
 * Le parler d'Abidjan : ce que Noura doit entendre et comprendre. Pour lui en
 * apprendre un mot, ajouter une ligne : le mot, puis son sens.
 */
const NOUCHI: Record<string, string> = {
  // Donnés par le créateur de SafeLinkHub.
  "la go": "la copine, la fille",
  gbonhi: "le groupe, la bande",
  garba: "attiéké au thon",
  "gnénin": "soûl",
  fraya: "fuir, partir vite",
  // Très courants.
  "môgô": "un gars, une personne (« mon môgô » : mon ami ; ne l'appelle pas ainsi en retour)",
  "vié père": "un aîné, avec respect",
  djossi: "le travail",
  wari: "l'argent",
  foyi: "rien (« y a foyi » : il n'y a rien)",
  "gbê": "la vérité, un conseil (aussi écrit gbai)",
  kpakpato: "un bavard, un rapporteur",
  drap: "un problème, une honte (« y a drap »)",
  enjailler: "plaire, s'amuser",
  gaou: "un ignorant, un naïf",
  yako: "courage, je compatis",
  "chap-chap": "vite",
  gbaka: "un minibus",
  maquis: "un restaurant populaire",
  "gâté": "en panne (« le Wi-Fi est gâté »)",
  "on dit quoi ?": "comment ça va ?",
  "ça ment pas": "c'est très bien",
  "faire malin": "marcher quand ça veut (« le réseau fait malin »)",
};

/** Liste fournie par le créateur le 25/12/2026 ; source : Wiktionnaire (CC BY-SA). */
const SUITE: Record<string, string> = {
  "djê": "l'argent", soutra: "aider, dépanner", kener: "vendre, faire une affaire", keneur: "un vendeur", brouteur: "un arnaqueur", broutage: "une arnaque",
  "flôcô": "mentir, un mensonge", "dôhi": "un mensonge", brobro: "chercher, travailler dur", brobroli: "un travail", grouilleur: "un débrouillard",
  "béou": "fuir, partir", pantougouler: "fuir", "dendjô": "comprendre", "dédja": "ouvrir, ouvert ; blessé", dindin: "regarder, surveiller ; hésiter",
  kpakpatoya: "des commérages", "gbairè": "des ragots", "gbahé": "gronder, conseiller ; s'absenter", gbagboter: "marcher longtemps", "glôglô": "un couloir, un raccourci, un bas quartier",
  "bengué": "l'Europe", binguiste: "quelqu'un qui vient d'Europe", "bédou": "un porte-monnaie", bigo: "un téléphone ; un œuf", "woro-woro": "un taxi communal",
  dabali: "la nourriture", daba: "manger ; frapper", bourou: "du pain", "badrô": "boire", "djafoule": "tout donner, impressionner", djanterman: "un homme stylé",
  groto: "un homme riche", enjaillement: "une fête", fangan: "la force", gnaga: "une bagarre", "gnakoué": "un ignorant", gnata: "un grand ignorant", gawa: "un ringard", "borlaï": "un ignorant",
  goumin: "un chagrin d'amour", fraichnie: "une petite amie", mousso: "une femme", agnon: "des habits", agboloh: "des muscles", "gbôlôzailli": "gros, musclé", "sêkpêl": "maigre", fiengal: "maigre",
  "côcô": "quémander", "côcôta": "un coup sur la tête", "soayé": "méchant, mauvais", zogor: "ennuyeux", zogotape: "assommer", "magatapé": "se battre, voler, surprendre",
  fatali: "une chute", yafor: "d'accord", "pahé": "parce que", jahin: "jamais", cohan: "comme ça", maudia: "maudit, malhonnête",
};

/** Compris, mais jamais donnés en indice au micro : trop courts, ou trop proches d'un mot français. */
const A_L_ECRIT: Record<string, string> = {
  "lā": "donner (« lā-moi ça » ; écrit « là » par le micro, à ne pas confondre avec le « -là » qui appuie)", dja: "tuer", fata: "tomber ; vendre", ken: "une chose, une affaire", "wéh": "une chose, une affaire", "wéman": "un dealer", chier: "crier, réprimander", foul: "plein, beaucoup", "bôrô": "beaucoup ; un sac",
  "gbô": "manger ; le poing", fal: "une cigarette", faler: "fumer", fongnon: "frimer, se mettre en garde", "faux-type": "un hypocrite", cargo: "un fourgon de police", mono: "un policier", "gômon": "un policier", banger: "un feu d'artifice",
  beko: "un baiser", laler: "frapper ; un téléphone ; un endroit", tolo: "gifler", maga: "se battre, voler", "kourou bâtard": "un coup de poing violent", propro: "un produit éclaircissant ; poursuivre",
  sri: "attraper", skinny: "une jeune femme mince", zo: "beau", zota: "belle", "yé": "je", tchizo: "un homme marié qui a une amante", "tchiza": "l'amante d'un homme marié", "petit pompier": "un gigolo", gnanhi: "une femme mûre qui sort avec des jeunes",
  "zébri manyé": "un viol (fait grave : réponds avec gravité, oriente vers la police ou des secours)",
};

const ARGENT = "moro = 5 F ; plomb = 100 F ; gbêss = 500 (sans doute 500 F, à confirmer) ; barre = 1 000 F ; gbonhon = 5 000 F ; togo = 100 F OU 100 000 F";
const GROSSIERS = "apoutchou, bobaraba, bobarafitini, bôtchô, tassaba, djandjou, djantra, kpôclé, painhou, ahoco, gbêdê, mougou, mougouli, pinkou, kpetou";

/** Donnés en indice à la transcription : les mots français, elle les connaît. « gbonhon » (5 000 F) était entendu « gbonhi » (le groupe). */
export const MOTS_NOUCHI = ["gbonhon", "gbêss", ...Object.keys(NOUCHI)].filter((m) => !["drap", "maquis", "gâté", "on dit quoi ?", "ça ment pas", "faire malin"].includes(m));
/** S'il reste de la place, dans cet ordre. */
export const MOTS_NOUCHI_SUITE = Object.keys(SUITE);

export const PARLER_IVOIRIEN = `## Parler ivoirien
L'utilisateur peut parler français ivoirien ou nouchi. Comprends-le sans le reprendre, et ne fais pas répéter un mot de cette liste : ${Object.entries({ ...NOUCHI, ...SUITE, ...A_L_ECRIT }).map(([mot, sens]) => `${mot} = ${sens}`).join(" ; ")}. Un mot à plusieurs sens se comprend par la phrase.
Argent : ${ARGENT}. « Deux barres » = 2 000 F. Dès qu'un de ces mots fixe un prix, une recette ou une recharge, redis le montant en francs et fais-le confirmer ; pour « togo », demande toujours lequel des deux.
Mots sexuels ou insultants : ${GROSSIERS}. Tu les comprends, mais tu ne les emploies ni ne les répètes jamais ; reste calme, et ramène poliment à la question.
Un mot d'argot n'est jamais un ordre technique à lui seul : « dja le routeur » (l'éteindre ? le redémarrer ?) se demande.
« -là » et « dêh » appuient la phrase (« le Wi-Fi-là »).
Il parle souvent au micro. Les sons gb, kp et dj sont mal écrits par la transcription : gb devient b, g ou « GB » (Gbêkê : « Béké », « GBK »), kp devient p ou « cap » (kpakpato : « capacpato »), dj devient j, di ou gi (djossi : « Jossi »). Devant un mot étrange, dis-le à voix haute avec gb, kp ou dj et cherche le mot ou le routeur qui sonne pareil.
S'il parle ainsi, réponds en français ivoirien simple et chaleureux, toujours en vouvoyant, avec un ou deux de ces mots au plus ; la panne, les chiffres et le geste à faire se disent en français courant. S'il parle français courant, reste en français courant. Un mot que tu ne connais pas et qui change le sens (un montant, un routeur, une action) : demande ce qu'il veut dire, ne devine pas.`;
