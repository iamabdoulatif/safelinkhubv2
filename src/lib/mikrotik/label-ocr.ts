/**
 * Lecture d'une photo d'étiquette MikroTik par l'IA du SaaS : Mistral OCR
 * (même fournisseur, même clé MISTRAL_API_KEY que l'assistant). Serveur
 * uniquement : la clé ne quitte jamais le serveur, l'image n'est pas gardée.
 * Appel direct, sans SDK — voir lib/ai/mistral.ts pour la raison.
 * https://docs.mistral.ai/capabilities/document_ai/basic_ocr/
 */

const ENDPOINT = "https://api.mistral.ai/v1/ocr";

export function isLabelOcrConfigured(): boolean {
  return Boolean(process.env.MISTRAL_API_KEY);
}

/**
 * Renvoie le texte lu, débarrassé du balisage Markdown que renvoie l'OCR
 * (tableaux, gras) pour que parseMikrotikLabel retrouve « Password: … ».
 */
export async function ocrLabelImage(bytes: Uint8Array, mime: string): Promise<string> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new Error("Lecture automatique non activée.");
  const response = await fetch(ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.MISTRAL_OCR_MODEL || "mistral-ocr-latest",
      document: { type: "image_url", image_url: `data:${mime};base64,${Buffer.from(bytes).toString("base64")}` },
    }),
  });
  if (!response.ok) {
    // Statut seul : le corps d'erreur peut reprendre la requête (donc la photo).
    console.error("[label-ocr] Mistral %d", response.status);
    throw new Error("Lecture automatique indisponible pour l'instant. Saisissez le mot de passe.");
  }
  const data = (await response.json()) as { pages?: { markdown?: string }[] };
  return markdownToText((data.pages ?? []).map((p) => p.markdown ?? "").join("\n"));
}

/** Retire le balisage Markdown (| * # `) sans toucher aux valeurs alphanumériques. */
export function markdownToText(markdown: string): string {
  return markdown.replace(/[|*#`]/g, " ");
}
