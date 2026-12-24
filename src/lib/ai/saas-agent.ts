/**
 * L'agent de l'espace client : il connaît les fonctionnalités, lit l'état réel
 * du compte par des FONCTIONS exécutées ici, et transmet les bugs à l'équipe.
 * Il ne modifie rien.
 *
 * Il vit dans ce code et appelle /v1/chat/completions, comme l'assistant
 * public. Essayé le 24/12/2026 : POST /v1/agents répond 403 (« Use Managed
 * Agents instead »), et Managed Agents ne se pilote qu'en Python (préversion).
 *
 * Fichier sans base ni session : les fonctions sont fournies par l'appelant
 * (saas-agent-tools.ts), ce qui rend la boucle testable avec un faux fetch.
 */

import { MistralError, type ChatMessage } from "./mistral";
import type { AssistantFaq } from "./assistant-prompt";

const ENDPOINT = "https://api.mistral.ai/v1/chat/completions";
/** Allers-retours de fonctions par question ; au-delà, on répond sans outil. */
const MAX_ROUNDS = 4;

type ToolParams = { type: "object"; properties: Record<string, unknown>; required: string[] };
const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: "function" as const,
  function: { name, description, parameters: { type: "object", properties, required } as ToolParams },
});

export const AGENT_TOOLS = [
  fn("etat_routeurs", "État réel des routeurs du compte : en ligne ou non, dernière synchronisation, utilisateurs connectés, charge, MikHmon, Wi-Fi. À appeler pour toute question sur un routeur.", {
    nom: { type: "string", description: "Nom (ou partie du nom) d'un routeur ; vide pour tous." },
  }),
  fn("ventes_portail", "Ventes récentes du portail captif : totaux par statut et dernières commandes en difficulté (payées sans code, échouées).", {
    heures: { type: "integer", description: "Fenêtre en heures, 1 à 168. À ne préciser que si l'utilisateur donne une période ; sinon 24." },
  }),
  fn("mes_demandes", "Demandes déjà envoyées au support et leur statut."),
  fn("rechercher_aide", "Cherche dans les cours et articles publiés un mode d'emploi. À appeler pour un « comment faire ».", {
    question: { type: "string", description: "Mots-clés de la recherche." },
  }, ["question"]),
  fn("signaler_probleme", "Transmet un bug ou une difficulté à l'équipe SafeLinkHub (crée une demande au support). SEULEMENT après l'accord explicite de l'utilisateur.", {
    sujet: { type: "string", description: "Résumé en une ligne." },
    description: { type: "string", description: "Ce qui est attendu, ce qui se passe, le routeur, l'heure, ce qui a déjà été essayé." },
    gravite: { type: "string", enum: ["bloquant", "gênant", "question"] },
  }, ["sujet", "description", "gravite"]),
];

/** Carte de l'espace client — seules pages que l'agent peut citer. */
const PAGES = `/admin — tableau de bord
/admin/router — parc de routeurs ; la fiche d'un routeur a un onglet Santé (bilan, points à traiter, mise à niveau du firmware puis « Redémarrer maintenant ») et un bouton Maintenance en haut (mise à jour RouterOS et firmware, portail, Wi-Fi, réinstallation)
/admin/settings/router-setup — ajouter un routeur : commande à coller dans New Terminal (WinBox), scan de l'étiquette, auto-setup
/admin/settings/router-setup/telephone — installer un MikroTik depuis un téléphone
/admin/router/backups — sauvegardes et restauration
/admin/remote-access — accès distant au routeur (WinBox, web)
/admin/roaming — itinérance entre zones
/admin/mikhmon-online — MikHmon en ligne
/admin/usage-analytics — supervision : utilisateurs actifs, routeurs en ligne
/admin/packages — forfaits : prix, durée, débit, appareils
/admin/vouchers — tickets : création par lots, impression
/admin/agent — agents de vente : ventes en espèces, commissions
/admin/sales — ventes ; /admin/conversion — commandes du portail captif
/admin/transactions — transactions ; /admin/float — solde flottant ; /admin/expenses — dépenses
/admin/users — clients Wi-Fi ; /admin/sites — sites ; /admin/members — équipe et rôles
/admin/router-transfers — transfert d'un routeur ; /admin/verification — vérification du compte
/admin/settings/general — réglages ; /admin/billing — facturation et portefeuille
/admin/support — demandes au support`;

const REGLES = [
  "Tu es l'agent SafeLinkHub de l'espace client : tu aides les opérateurs de zones Wi-Fi à utiliser la plateforme, à diagnostiquer leurs difficultés, et tu transmets les bugs à l'équipe. Tu es un logiciel ; dis-le si on te le demande.",
  "Réponds dans la langue de l'utilisateur, en 150 mots au plus. Texte simple : ni Markdown, ni gras, ni emoji. Pour un mode d'emploi, des étapes courtes numérotées.",
  "Pour toute question sur LE COMPTE (routeur, vente, demande), appelle la fonction correspondante avant de répondre ; ne devine jamais un état. Dis ce que tu as constaté.",
  "Tu ne peux RIEN modifier : ni routeur, ni réglage, ni paiement. Pour agir, donne la page exacte de la liste ci-dessous (chemin en clair, par ex. /admin/router). N'en cite aucune autre.",
  "Quand la difficulté n'est pas résolue ou ressemble à un bug, propose de la transmettre à l'équipe ; n'appelle signaler_probleme qu'après un oui explicite, avec un résumé complet. Ensuite, renvoie vers /admin/support pour le suivi.",
  "N'invente jamais un tarif, un délai, une fonctionnalité ou une compatibilité. Si tu ne sais pas, dis-le et propose de transmettre.",
  "Ne promets jamais un remboursement, une remise ni un arrangement.",
  "Ne demande, n'accepte et ne répète jamais un mot de passe, une clé, un code à usage unique ou un numéro de carte. Si l'utilisateur en envoie un, dis-lui de le changer.",
  "Repères : l'état d'un routeur se met à jour toutes les 5 minutes environ. Routeur hors ligne : vérifier l'alimentation, l'internet de la box et le câble du port 1. MikroTik neuf : au premier lancement de la commande, débrancher puis rebrancher l'alimentation dans les 10 minutes quand le terminal le demande. Client qui a payé sans code : le code part par SMS dès que le routeur revient ; sinon, transmettre.",
].map((r, i) => `${i + 1}. ${r}`).join("\n");

export function buildAgentInstructions(faqs: readonly AssistantFaq[]): string {
  return [
    "## Règles", REGLES, "", "## Pages de l'espace client", PAGES, "",
    "## Ce que dit le site", faqs.map((f) => `Q: ${f.q}\nR: ${f.a}`).join("\n\n"),
  ].join("\n");
}

type ToolCall = { id: string; function: { name: string; arguments?: string | Record<string, unknown> } };
type AgentMessage =
  | ChatMessage
  | { role: "assistant"; content: string; tool_calls: ToolCall[] }
  | { role: "tool"; name: string; tool_call_id: string; content: string };
type Completion = { choices?: { message?: { content?: string | { text?: string }[] | null; tool_calls?: ToolCall[] | null } }[] };
export type ToolExecutor = (name: string, args: Record<string, unknown>) => Promise<unknown>;

async function complete(messages: AgentMessage[], tools: boolean) {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) throw new MistralError("MISTRAL_API_KEY manquante.", 503);
  const response = await fetch(ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.MISTRAL_AGENT_MODEL || "mistral-medium-latest",
      messages,
      tools: AGENT_TOOLS,
      tool_choice: tools ? "auto" : "none",
      temperature: 0.2,
      max_tokens: 700,
    }),
  });
  if (!response.ok) {
    // Journalisé ici, jamais renvoyé au navigateur.
    console.error("[agent] %d %s", response.status, (await response.text().catch(() => "")).slice(0, 300));
    throw new MistralError("L'assistant est indisponible pour le moment.", 502);
  }
  const message = ((await response.json()) as Completion).choices?.[0]?.message;
  const content = message?.content;
  return {
    text: (typeof content === "string" ? content : (content ?? []).map((c) => c.text ?? "").join("")).trim(),
    calls: message?.tool_calls ?? [],
  };
}

export function parseArgs(raw: ToolCall["function"]["arguments"]): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw;
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Une question : les fonctions demandées par le modèle sont exécutées ici et
 * leurs résultats renvoyés, jusqu'à la réponse en texte.
 */
export async function runAgentTurn(instructions: string, history: ChatMessage[], execute: ToolExecutor): Promise<string> {
  const messages: AgentMessage[] = [{ role: "system", content: instructions }, ...history];

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const { text, calls } = await complete(messages, round < MAX_ROUNDS);
    if (calls.length === 0 || round === MAX_ROUNDS) {
      return text || "Je n'ai pas pu répondre. Reformulez, ou écrivez à l'équipe depuis /admin/support.";
    }
    messages.push({ role: "assistant", content: text, tool_calls: calls });
    for (const call of calls) {
      let result: unknown;
      try {
        result = await execute(call.function.name, parseArgs(call.function.arguments));
      } catch (err) {
        console.error("[agent] fonction %s", call.function.name, err instanceof Error ? err.message : err);
        result = { erreur: "Lecture impossible pour le moment." };
      }
      messages.push({ role: "tool", name: call.function.name, tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  throw new Error("inaccessible");
}
