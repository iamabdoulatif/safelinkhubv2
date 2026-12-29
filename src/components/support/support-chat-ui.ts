/* Textes de l'habillage, dans les deux langues.
 *
 * Ils ne vivent pas dans les dictionnaires comme le reste du site, et c'est
 * délibéré : le composant est monté par le LAYOUT RACINE, qui ignore la langue
 * de la route (les pages anglaises vivent sous /en, pas sous app/[lang]). Le
 * dictionnaire devrait donc être chargé DEUX fois côté client pour douze
 * libellés. La langue se déduit du chemin, exactement comme localeHref. */
export const UI = {
  fr: {
    open: "Parler à Noura, l'assistante SafeLinkHub",
    close: "Fermer la conversation",
    title: "Noura",
    portrait: "Noura, l'assistante SafeLinkHub",
    subtitle: "Assistante IA de SafeLinkHub",
    placeholder: "Posez votre question…",
    send: "Envoyer",
    transcript: "Conversation avec Noura",
    intro: "Bonjour, je suis Noura, l'assistante IA de SafeLinkHub. Je vous présente la plateforme : ce qu'elle fait, ses tarifs, le matériel compatible et comment démarrer. Que voulez-vous savoir ?",
    relances: ["Je suis toujours là. Avez-vous déjà un réseau Wi-Fi à gérer, ou voulez-vous d'abord découvrir SafeLinkHub ?", "Prenez votre temps. Touchez le micro ou une question quand vous voulez."],
    suggestions: [
      "Comment démarrer avec SafeLinkHub ?",
      "Quels routeurs sont compatibles ?",
      "Qu'est-ce que le Safecoin ?",
    ],
    disclaimer: "Assistant automatique. Pour un cas précis,",
    human: "écrivez à l'équipe",
    retry: "Réessayer",
    error: "L'assistant est indisponible pour le moment.",
  },
  en: {
    open: "Talk to Noura, the SafeLinkHub assistant",
    close: "Close the conversation",
    title: "Noura",
    portrait: "Noura, the SafeLinkHub assistant",
    subtitle: "SafeLinkHub AI assistant",
    placeholder: "Ask your question…",
    send: "Send",
    transcript: "Conversation with Noura",
    intro: "Hi, I'm Noura, the SafeLinkHub AI assistant. I present the platform: what it does, its prices, supported hardware and how to get started. What would you like to know?",
    relances: ["I'm still here. Do you already run a Wi-Fi network, or would you like to discover SafeLinkHub first?", "Take your time. Tap the microphone or a question whenever you like."],
    suggestions: [
      "How do I get started with SafeLinkHub?",
      "Which routers are supported?",
      "What is Safecoin?",
    ],
    disclaimer: "Automated assistant. For a specific case,",
    human: "write to the team",
    retry: "Retry",
    error: "The assistant is unavailable right now.",
  },
} as const;

export type AssistantUiLocale = keyof typeof UI;

/** Noura, l'agent de l'espace client : mêmes clés, autre rôle (elle observe, dépanne, remet les accès). */
export const AGENT_UI = {
  fr: {
    ...UI.fr,
    placeholder: "Votre question…",
    relances: ["Je suis toujours là. Quel routeur ou quel ticket vous pose problème ?", "Prenez votre temps. Touchez le micro ou écrivez-moi quand vous voulez."],
    intro:
      "Akwaba ! Je suis Noura, votre assistante de dépannage SafeLinkHub. Je vous accompagne pour régler vos difficultés et les pannes de toutes vos zones Wi-Fi. Merci de votre confiance : rien ne change sans votre accord. Écrivez, parlez, ou montrez-moi le problème avec la caméra.",
    suggestions: [
      "Fais le point de mes revenus du mois",
      "Quels routeurs ont un problème ?",
      "Le portail Wi-Fi ne s'affiche plus",
      "Donne-moi l'accès MikHmon d'un routeur",
      "Un client a payé sans recevoir son code",
      "Regarde avec ma caméra",
    ],
    disclaimer: "Rien ne change sans votre accord. Ne dictez ni mot de passe ni code.",
    human: "Voir mes demandes",
  },
  en: {
    ...UI.en,
    placeholder: "Your question…",
    relances: ["I'm still here. Which router or ticket is giving you trouble?", "Take your time. Tap the microphone or write to me whenever you like."],
    intro:
      "Akwaba! I'm Noura, your SafeLinkHub troubleshooting assistant. I help you sort out any difficulty and any outage across your Wi-Fi zones. Thank you for your trust: nothing changes without your approval. Type, talk, or show me the problem with the camera.",
    suggestions: [
      "Sum up my revenue this month",
      "Which routers have a problem?",
      "The Wi-Fi portal no longer shows",
      "Give me the MikHmon access of a router",
      "A customer paid but got no code",
      "Look through my camera",
    ],
    disclaimer: "Nothing changes without your approval. Never dictate passwords or codes.",
    human: "See my requests",
  },
} as const;

/** Portrait imaginaire, généré le 24/12/2026 : ce n'est le visage de personne. */
export const NOURA = "/brand/noura.webp";
