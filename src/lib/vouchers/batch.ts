/**
 * Code de LOT au format MikHmon : `vc-<3 chiffres>-<mm.jj.aa>-<commentaire>`.
 *
 * Posé en `comment` de chaque utilisateur hotspot du lot. Le préfixe `vc` n'est
 * pas décoratif : le script on-login des profils (voucher-profiles.ts) ne pose
 * l'échéance que si le commentaire est vide ou commence par `vc`/`up` — tout
 * autre commentaire donnerait un ticket qui n'expire jamais. À la 1ʳᵉ
 * connexion, le routeur remplace ce commentaire par la date d'expiration ;
 * le lot reste connu en base (vouchers.batch_code).
 */
export function batchComment(note: string | null, now = new Date()): string {
  const p2 = (n: number) => String(n).padStart(2, "0");
  const day = `${p2(now.getUTCMonth() + 1)}.${p2(now.getUTCDate())}.${p2(now.getUTCFullYear() % 100)}`;
  // ponytail: 900 tirages par jour, comme MikHmon ; collision possible au-delà de ~30 lots/jour au même commentaire.
  const rand = 100 + Math.floor(Math.random() * 900);
  // Finit dans un nom de script du journal MikHmon, et Winbox affiche mal l'UTF-8 : ASCII simple.
  const tail = (note ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ._-]/g, "")
    .trim()
    .slice(0, 40);
  return `vc-${rand}-${day}${tail ? `-${tail}` : ""}`;
}

/** Commentaire RouterOS qui est un code de lot MikHmon (et pas une échéance). */
export function isBatchComment(comment: string | null | undefined): comment is string {
  return !!comment && /^(vc|up)-\d+-\d\d\.\d\d\.\d\d/.test(comment);
}
