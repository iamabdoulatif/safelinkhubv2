import { MOTS_NOUCHI, MOTS_NOUCHI_SUITE } from "./nouchi";
import { NOMS_LOCAUX } from "./prononciation";

/** Les mots du métier, que la transcription écorche sans cela (« MikHmon » → « mimon »). */
const JARGON = [
  "MikroTik", "MikHmon", "WinBox", "WebFig", "SafeLinkHub", "RouterOS", "RouterBOARD", "hotspot", "walled-garden",
  "hAP ax2", "hAP ax3", "hAP ax lite", "RB4011", "RB951", "L009", "Starlink", "Wave", "Orange Money", "MTN MoMo", "Moov Money",
];

/** Mistral documente cent indices au plus. */
const MAX_INDICES = 100;

/** Les routeurs du compte d'abord : ce sont eux qu'on nomme. Essayé le 25/12/2026 : sans indice, « Djékanou » s'écrit « JKanoo ». */
export const indices = (routeurs: readonly string[]) =>
  [...new Set([...routeurs.slice(0, 35), ...JARGON, ...MOTS_NOUCHI, ...NOMS_LOCAUX, ...MOTS_NOUCHI_SUITE].map((m) => m.trim().slice(0, 60)).filter(Boolean))].slice(0, MAX_INDICES);

export async function transcrire(audio: File, langue: "fr" | "en", routeurs: readonly string[] = []): Promise<string> {
  const form = new FormData();
  form.append("model", process.env.MISTRAL_VOICE_MODEL || "voxtral-mini-transcribe-3");
  form.append("language", langue);
  form.append("file", audio, audio.name || "voix");
  for (const mot of indices(routeurs)) form.append("context_bias", mot);
  const response = await fetch("https://api.mistral.ai/v1/audio/transcriptions", {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
    body: form,
  });
  if (!response.ok) throw new Error(`${response.status} ${(await response.text().catch(() => "")).slice(0, 300)}`);
  const { text } = (await response.json()) as { text?: string };
  return (text ?? "").trim();
}
