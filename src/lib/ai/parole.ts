/** Une prise de parole : au-delà, l'écran découpe (voir blocs() dans agent-ui.ts). */
export const PAROLE_MAX_CHARS = 400;

/* Voix féminines du catalogue Mistral (GET /v1/audio/voices), comparées le
   24/12/2026 : Marie est la plus grave et la plus posée des françaises, et
   prononce bien « Noura ». Aucune voix à l'accent ivoirien n'existe. */
const VOIX = {
  fr: "01a1536e-a46c-7101-b6e9-1ebda46309fd", // Marie ; aussi : Léa, Manon, Camille
  en: "cbe96cf0-85ec-4a10-accb-0b35c93b6dfd", // Jane
};

/** La voix de Noura : un texte court → un MP3. */
export async function parler(texte: string, langue: "fr" | "en"): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch("https://api.mistral.ai/v1/audio/speech", {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
    // « latest » refuse ces voix (« not supported by this speech v1 tokenizer »).
    body: JSON.stringify({ model: "voxtral-mini-tts-3", input: texte, voice_id: VOIX[langue], response_format: "mp3" }),
  });
  if (!response.ok) throw new Error(`${response.status} ${(await response.text().catch(() => "")).slice(0, 300)}`);
  const { audio_data } = (await response.json()) as { audio_data?: string };
  if (!audio_data) throw new Error("réponse sans audio");
  return Uint8Array.from(Buffer.from(audio_data, "base64"));
}
