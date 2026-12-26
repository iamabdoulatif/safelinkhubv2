import type { Ton } from "./ton";

/** Une prise de parole : au-delà, l'écran découpe (voir blocs() dans agent-ui.ts). */
export const PAROLE_MAX_CHARS = 400;

/* Voix féminines du catalogue Mistral (GET /v1/audio/voices), comparées le
   24/12/2026 : Marie est la plus grave et la plus posée des françaises, et
   prononce bien « Noura ». Aucune voix à l'accent ivoirien n'existe. */
const VOIX = {
  fr: "01a1536e-a46c-7101-b6e9-1ebda46309fd", // Marie ; aussi : Léa, Manon, Camille
  en: "cbe96cf0-85ec-4a10-accb-0b35c93b6dfd", // Jane
};

/** Les mêmes voix, avec une émotion. Il n'existe pas de Jane joyeuse : la sienne reste assurée. */
const EMOTIONS: Record<"fr" | "en", Partial<Record<Ton, string>>> = {
  fr: {
    joie: "49d024dd-981b-4462-bb17-74d381eb8fd7", // Marie - Happy
    curiosite: "e0580ce5-e63c-4cbe-88c8-a983b80c5f1f", // Marie - Curious
    calme: "5a271406-039d-46fe-835b-fbbb00eaf08d", // Marie - Neutral, « posée » ; Sad est trop sombre pour rassurer
  },
  en: {
    curiosite: "5de47977-6e47-4266-a938-3bc1d76b4676", // Jane - Curious
    calme: "82c99ee6-f932-423f-a4a3-d403c8914b8d", // Jane - Neutral
  },
};

/* Accueils, relances et réponses des boutons sont les mêmes pour tous : la voix
   n'est payée qu'une fois. ponytail: mémoire du process, 60 phrases (~3 Mo) ;
   base ou disque si la facture de voix le demande. */
const dejaDites = new Map<string, Uint8Array<ArrayBuffer>>();

/** Phrase déjà payée, ou null : elle n'a pas à entamer un quota. */
export function dejaDite(texte: string, langue: "fr" | "en"): Uint8Array<ArrayBuffer> | null {
  const cle = `${langue}:${texte}`;
  const son = dejaDites.get(cle);
  if (!son) return null;
  dejaDites.delete(cle);
  dejaDites.set(cle, son);
  return son;
}

/** Pour les pages publiques, où les mêmes phrases reviennent à chaque visiteur. */
export async function parlerEtRetenir(texte: string, langue: "fr" | "en"): Promise<Uint8Array<ArrayBuffer>> {
  const son = await parler(texte, langue);
  dejaDites.set(`${langue}:${texte}`, son);
  if (dejaDites.size > 60) dejaDites.delete(dejaDites.keys().next().value!);
  return son;
}

/** La voix de Noura : un texte court → un MP3. */
export async function parler(texte: string, langue: "fr" | "en", ton?: Ton): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch("https://api.mistral.ai/v1/audio/speech", {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
    // « latest » refuse ces voix (« not supported by this speech v1 tokenizer »).
    body: JSON.stringify({ model: "voxtral-mini-tts-3", input: texte, voice_id: (ton && EMOTIONS[langue][ton]) || VOIX[langue], response_format: "mp3" }),
  });
  if (!response.ok) throw new Error(`${response.status} ${(await response.text().catch(() => "")).slice(0, 300)}`);
  const { audio_data } = (await response.json()) as { audio_data?: string };
  if (!audio_data) throw new Error("réponse sans audio");
  return Uint8Array.from(Buffer.from(audio_data, "base64"));
}
