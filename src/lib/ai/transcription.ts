import { NOMS_LOCAUX } from "./prononciation";

/** Les mots du métier, que la transcription écorche sans cela (« MikHmon » → « mimon »). */
const JARGON = [
  "MikroTik", "MikHmon", "WinBox", "WebFig", "SafeLinkHub", "RouterOS", "RouterBOARD", "hotspot", "walled-garden",
  "hAP ax2", "hAP ax3", "hAP ax lite", "RB4011", "RB951", "L009", "Starlink", "Wave", "Orange Money", "MTN MoMo", "Moov Money",
];

export async function transcrire(audio: File, langue: "fr" | "en"): Promise<string> {
  const form = new FormData();
  form.append("model", process.env.MISTRAL_VOICE_MODEL || "voxtral-mini-transcribe-3");
  form.append("language", langue);
  form.append("file", audio, audio.name || "voix");
  for (const mot of [...JARGON, ...NOMS_LOCAUX]) form.append("context_bias", mot);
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
