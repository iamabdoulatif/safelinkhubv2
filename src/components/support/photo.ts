/** Assez pour lire un terminal photographié, assez petit pour une connexion mobile. */
const COTE_MAX = 1600;

/** Réduit une photo dans le navigateur et la rend en JPEG (data URL). Jette si elle ne s'ouvre pas. */
export async function reduirePhoto(fichier: Blob): Promise<string> {
  const adresse = URL.createObjectURL(fichier);
  try {
    // <img> plutôt que createImageBitmap : il applique l'orientation EXIF partout, et lit le HEIC des iPhone.
    const image = new Image();
    image.src = adresse;
    await image.decode();
    const echelle = Math.min(1, COTE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    const toile = document.createElement("canvas");
    toile.width = Math.max(1, Math.round(image.naturalWidth * echelle));
    toile.height = Math.max(1, Math.round(image.naturalHeight * echelle));
    const dessin = toile.getContext("2d");
    if (!dessin) throw new Error("canvas");
    dessin.fillStyle = "#fff"; // une capture transparente deviendrait noire
    dessin.fillRect(0, 0, toile.width, toile.height);
    dessin.drawImage(image, 0, 0, toile.width, toile.height);
    return toile.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(adresse);
  }
}
