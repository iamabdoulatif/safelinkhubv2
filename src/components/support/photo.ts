/** Assez pour lire un terminal photographié, assez petit pour une connexion mobile. */
const COTE_MAX = 1600;

/** Une image ou une vidéo, réduite et rendue en JPEG (data URL). */
export function enJpeg(source: CanvasImageSource, largeur: number, hauteur: number): string {
  const echelle = Math.min(1, COTE_MAX / Math.max(largeur, hauteur));
  const toile = document.createElement("canvas");
  toile.width = Math.max(1, Math.round(largeur * echelle));
  toile.height = Math.max(1, Math.round(hauteur * echelle));
  const dessin = toile.getContext("2d");
  if (!dessin) throw new Error("canvas");
  dessin.fillStyle = "#fff"; // une capture transparente deviendrait noire
  dessin.fillRect(0, 0, toile.width, toile.height);
  dessin.drawImage(source, 0, 0, toile.width, toile.height);
  return toile.toDataURL("image/jpeg", 0.8);
}

/** Réduit une photo dans le navigateur et la rend en JPEG (data URL). Jette si elle ne s'ouvre pas. */
export async function reduirePhoto(fichier: Blob): Promise<string> {
  const adresse = URL.createObjectURL(fichier);
  try {
    // <img> plutôt que createImageBitmap : il applique l'orientation EXIF partout, et lit le HEIC des iPhone.
    const image = new Image();
    image.src = adresse;
    await image.decode();
    return enJpeg(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(adresse);
  }
}
