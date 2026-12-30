/**
 * Ce qu'on accepte de faire payer.
 *
 * L'endpoint de l'assistant est PUBLIC et chaque appel coûte : la validation
 * n'est donc pas une politesse d'API, c'est la porte. Elle vit à part de la
 * route parce qu'un fichier de route Next n'expose que ses méthodes HTTP —
 * ici, elle se relit et s'éprouve seule.
 */

import type { ChatMessage } from "./mistral";

/** Même plafond que MAX_DOCUMENT_CHARS (document.ts), que ce module partagé n'importe pas. */
const DOCUMENT_CHARS = 24_000;

/** Un échange plus long qu'un tour de parole raisonnable est refusé. */
export const MAX_MESSAGES = 16;
export const MAX_CHARS = 1200;
/** Espace client : on y colle un message d'erreur ou un bout de journal. */
export const AGENT_MAX_CHARS = 4000;
/** Photo réduite par le navigateur (1280 px, JPEG) : 200 à 400 Ko d'ordinaire. */
export const MAX_IMAGE_CHARS = 2_000_000;

export type ChatRequestVerdict =
  | { ok: true; messages: ChatMessage[]; locale: "fr" | "en" }
  | { ok: false; reason: "shape" | "empty" | "too_many" | "too_long" | "not_a_question" };

export function parseChatRequest(body: unknown, maxChars = MAX_CHARS): ChatRequestVerdict {
  const payload = body as { messages?: unknown; locale?: unknown } | null;
  const raw = payload?.messages;
  if (!Array.isArray(raw)) return { ok: false, reason: "shape" };
  if (raw.length === 0) return { ok: false, reason: "empty" };
  if (raw.length > MAX_MESSAGES) return { ok: false, reason: "too_many" };

  const messages: ChatMessage[] = [];
  for (const item of raw) {
    const role = (item as { role?: unknown })?.role;
    const content = (item as { content?: unknown })?.content;
    // Le rôle « system » est refusé À DESSEIN : c'est le cadrage, et il est
    // posé par le serveur. Accepté du client, n'importe qui remplacerait les
    // règles de l'assistant par les siennes.
    if (role !== "user" && role !== "assistant") return { ok: false, reason: "shape" };
    if (typeof content !== "string") return { ok: false, reason: "shape" };
    const trimmed = content.trim();
    if (!trimmed) return { ok: false, reason: "empty" };
    if (trimmed.length > maxChars) return { ok: false, reason: "too_long" };
    messages.push({ role, content: trimmed });
  }

  // Le dernier tour doit être une question : sinon un client pourrait faire
  // régénérer la même réponse en boucle, à nos frais.
  if (messages[messages.length - 1].role !== "user") {
    return { ok: false, reason: "not_a_question" };
  }

  return { ok: true, messages, locale: payload?.locale === "en" ? "en" : "fr" };
}

export type ChampFormulaire = { id: string; libelle: string; valeur: string; aide: string; options: string[] };
export type Formulaire = { etape: string; etat: string; champs: ChampFormulaire[] };

/**
 * Le formulaire que l'utilisateur a sous les yeux (auto-setup), pour que Noura
 * le remplisse à sa voix. Vient du navigateur : taille et forme bornées, et
 * tout ce qui est mal formé est ignoré plutôt que refusé.
 */
export function parseFormulaire(body: unknown): Formulaire | null {
  const brut = (body as { formulaire?: { etape?: unknown; etat?: unknown; champs?: unknown } } | null)?.formulaire;
  if (!brut || typeof brut.etape !== "string" || !Array.isArray(brut.champs)) return null;
  const court = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const champs = brut.champs.slice(0, 40).flatMap((c: Record<string, unknown> | null): ChampFormulaire[] => {
    const id = c?.id;
    if (typeof id !== "string" || !/^[a-z_]{2,40}$/.test(id)) return [];
    const options = Array.isArray(c?.options) ? c.options.slice(0, 40).map((o) => court(o, 80)).filter(Boolean) : [];
    return [{ id, libelle: court(c?.libelle, 80) || id, valeur: court(c?.valeur, 400), aide: court(c?.aide, 400), options }];
  });
  return { etape: court(brut.etape, 120), etat: court(brut.etat, 600), champs };
}

export type Ecran = { page: string; boutons: string[] };

/** La page ouverte et les noms de ses boutons, pour que Noura montre où toucher. Borné comme le formulaire. */
export function parseEcran(body: unknown): Ecran | null {
  const brut = (body as { ecran?: { page?: unknown; boutons?: unknown } } | null)?.ecran;
  if (typeof brut?.page !== "string" || !/^\/admin[\w/-]{0,150}$/.test(brut.page) || !Array.isArray(brut.boutons)) return null;
  const boutons = brut.boutons.slice(0, 60).flatMap((b) => (typeof b === "string" ? b.replace(/\s+/g, " ").trim().slice(0, 60) : "") || []);
  return { page: brut.page, boutons: [...new Set(boutons)] };
}

export const imageAcceptee = (image: unknown): image is string =>
  typeof image === "string" && image.length <= MAX_IMAGE_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image);

/**
 * La photo jointe à la DERNIÈRE question, ou à défaut la dernière envoyée : une
 * seule part au modèle, les précédentes ont déjà été décrites dans le fil.
 * `null` : pas de photo ; `false` : photo refusée (format, taille).
 */
export function parseChatImage(body: unknown): { index: number; url: string } | null | false {
  const raw = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw)) return null;
  const index = raw.findLastIndex((m) => (m as { image?: unknown })?.image !== undefined);
  if (index < 0) return null;
  const { image, role } = raw[index] as { image: unknown; role: unknown };
  return role === "user" && imageAcceptee(image) ? { index, url: image } : false;
}

/** Le document joint le plus récent, déjà lu par /api/admin/agent/document. Mêmes règles que la photo. */
export function parseChatDocument(body: unknown): { index: number; nom: string; texte: string } | null | false {
  const raw = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw)) return null;
  const index = raw.findLastIndex((m) => (m as { document?: unknown })?.document !== undefined);
  if (index < 0) return null;
  const { document, role } = raw[index] as { document: { nom?: unknown; texte?: unknown } | null; role: unknown };
  if (role !== "user" || typeof document?.nom !== "string" || typeof document.texte !== "string") return false;
  if (!document.texte.trim() || document.texte.length > DOCUMENT_CHARS) return false;
  return { index, nom: document.nom.replace(/[\s«»<>]+/g, " ").trim().slice(0, 120) || "document", texte: document.texte };
}
