/* Textes de l'habillage, dans les deux langues.
 *
 * Ils ne vivent pas dans les dictionnaires comme le reste du site, et c'est
 * délibéré : le composant est monté par le LAYOUT RACINE, qui ignore la langue
 * de la route (les pages anglaises vivent sous /en, pas sous app/[lang]). Le
 * dictionnaire devrait donc être chargé DEUX fois côté client pour douze
 * libellés. La langue se déduit du chemin, exactement comme localeHref. */
export const UI = {
  fr: {
    open: "Ouvrir l'assistant SafeLinkHub",
    close: "Fermer l'assistant",
    title: "Assistant SafeLinkHub",
    subtitle: "Offre, tarifs, mise en route.",
    placeholder: "Posez votre question…",
    send: "Envoyer",
    transcript: "Conversation avec l'assistant",
    intro: "Bonjour ! Je réponds sur SafeLinkHub — offre, tarifs, matériel compatible, mise en route.",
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
    open: "Open the SafeLinkHub assistant",
    close: "Close the assistant",
    title: "SafeLinkHub assistant",
    subtitle: "Plans, pricing, getting started.",
    placeholder: "Ask your question…",
    send: "Send",
    transcript: "Conversation with the assistant",
    intro: "Hi! I answer questions about SafeLinkHub — plans, pricing, supported hardware, getting started.",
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
    open: "Parler à Noura, l'assistante SafeLinkHub",
    close: "Fermer la conversation",
    transcript: "Conversation avec Noura",
    title: "Noura",
    subtitle: "Assistante IA de SafeLinkHub",
    portrait: "Noura, l'assistante SafeLinkHub",
    intro:
      "Akwaba ! Moi, c'est Noura. Écrivez, parlez ou envoyez une photo : je regarde vos routeurs en direct, je fais le point de vos revenus et je prépare les correctifs. Rien ne change sans votre accord.",
    suggestions: [
      "Fais le point de mes revenus du mois",
      "Quels routeurs ont un problème ?",
      "Le portail Wi-Fi ne s'affiche plus",
      "Donne-moi l'accès MikHmon d'un routeur",
      "Un client a payé sans recevoir son code",
    ],
    disclaimer: "Rien ne change sans votre accord. Ne dictez ni mot de passe ni code.",
    human: "Voir mes demandes",
  },
  en: {
    ...UI.en,
    open: "Talk to Noura, the SafeLinkHub assistant",
    close: "Close the conversation",
    transcript: "Conversation with Noura",
    title: "Noura",
    subtitle: "SafeLinkHub AI assistant",
    portrait: "Noura, the SafeLinkHub assistant",
    intro:
      "Akwaba! I'm Noura. Type, talk or send a photo: I watch your routers live, add up your revenue and prepare the fixes. Nothing changes without your approval.",
    suggestions: [
      "Sum up my revenue this month",
      "Which routers have a problem?",
      "The Wi-Fi portal no longer shows",
      "Give me the MikHmon access of a router",
      "A customer paid but got no code",
    ],
    disclaimer: "Nothing changes without your approval. Never dictate passwords or codes.",
    human: "See my requests",
  },
} as const;

/** Portrait imaginaire, généré le 24/12/2026 : ce n'est le visage de personne. */
export const NOURA = "/brand/noura.webp";
