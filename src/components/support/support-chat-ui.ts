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

/** L'agent de l'espace client : mêmes clés, autre rôle (il observe, dépanne, remet les accès). */
export const AGENT_UI = {
  fr: {
    ...UI.fr,
    title: "Agent SafeLinkHub",
    subtitle: "Dépannage, accès, ventes.",
    intro:
      "Bonjour ! Écrivez, parlez ou envoyez une photo. J'observe vos routeurs en direct, je cherche la cause et je prépare le correctif. Rien ne change sans votre accord.",
    suggestions: [
      "Quels routeurs ont un problème ?",
      "Le portail Wi-Fi ne s'affiche plus",
      "Donne-moi l'accès MikHmon d'un routeur",
      "Un client a payé sans recevoir son code",
    ],
    disclaimer: "Ni mot de passe ni code dans vos messages.",
    human: "Voir mes demandes",
  },
  en: {
    ...UI.en,
    title: "SafeLinkHub agent",
    subtitle: "Troubleshooting, access, sales.",
    intro:
      "Hi! Type, talk or send a photo. I watch your routers live, find the cause and prepare the fix. Nothing changes without your approval.",
    suggestions: [
      "Which routers have a problem?",
      "The Wi-Fi portal no longer shows",
      "Give me the MikHmon access of a router",
      "A customer paid but got no code",
    ],
    disclaimer: "No passwords or codes in your messages.",
    human: "See my requests",
  },
} as const;

