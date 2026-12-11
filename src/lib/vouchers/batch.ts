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

const UNIT_LETTER: Record<string, string> = { Minutes: "mn", Hours: "h", Days: "j", Weeks: "s", Months: "m" };

/** Préfixe des codes selon la durée du forfait : 01-JOUR → 1j, 03-JOURS → 3j,
 *  01-SEMAINE → 1s, 01-MOIS → 1m, 12-HEURES → 12h, 05-MINS → 5mn. */
export function ticketPrefix(pkg: { durationValue: number; durationUnit: string }): string {
  const letter = UNIT_LETTER[pkg.durationUnit];
  return letter && pkg.durationValue > 0 ? `${pkg.durationValue}${letter}` : "";
}

/** Commentaire RouterOS qui est un code de lot MikHmon (et pas une échéance). */
export function isBatchComment(comment: string | null | undefined): comment is string {
  return !!comment && /^(vc|up)-\d+-\d\d\.\d\d\.\d\d/.test(comment);
}
