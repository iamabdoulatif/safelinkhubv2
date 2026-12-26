import type { NextRequest } from "next/server";
import { requireAdminSession } from "@/lib/auth/session";
import { isLabelOcrConfigured, ocrLabelImage } from "@/lib/mikrotik/label-ocr";
import { parseMikrotikLabel } from "@/lib/mikrotik/label-parse";

// Scan de l'étiquette usine MikroTik : le navigateur envoie la photo (champ
// `image`), le serveur la fait lire par Mistral OCR puis renvoie les champs parsés
// (modèle, SN, user, MOT DE PASSE par défaut, clé WiFi, MACs). Réservé admin.
// L'image n'est pas persistée : OCR à la volée, puis jetée.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Le navigateur réduit la photo (~2000 px, JPEG) : 5 Mo couvre largement.
const MAX_BYTES = 5_000_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: NextRequest) {
  const session = await requireAdminSession();
  if (!session) return Response.json({ error: "Non authentifié." }, { status: 401 });

  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("image");
    if (value instanceof File) file = value;
  } catch {
    return Response.json({ error: "Requête invalide." }, { status: 400 });
  }
  if (!file) return Response.json({ error: "Aucune image reçue." }, { status: 400 });
  if (!IMAGE_TYPES.has(file.type)) {
    return Response.json({ error: "Format d'image non pris en charge (JPEG, PNG ou WebP)." }, { status: 415 });
  }
  if (!isLabelOcrConfigured()) {
    return Response.json(
      { error: "Lecture automatique non activée sur ce serveur : saisissez le mot de passe de l'étiquette." },
      { status: 503 },
    );
  }
  if (file.size > MAX_BYTES) {
    return Response.json(
      { error: "Image trop lourde (max 5 Mo). Rapprochez-vous de l'étiquette." },
      { status: 413 },
    );
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = await ocrLabelImage(bytes, file.type);
    const label = parseMikrotikLabel(text);
    return Response.json({ label }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json(
      { error: "Échec de l'analyse de l'image." },
      { status: 500 },
    );
  }
}
