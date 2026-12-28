/** Que faut-il faire, maintenant, pour cette demande de ticket ? PUR : se teste sans base. */

export type Etape = "alerte" | "rappel" | "client" | "expirer";
export const ETAPES: readonly string[] = ["alerte", "rappel", "client", "expirer"];

export type Suivi = {
  status: "open" | "accepted" | "refused" | "expired";
  step: number;
  phone: string | null;
  clientNotifiedAt: Date | null;
  createdAt: Date;
};

const MINUTE = 60_000;
/** Au-delà, le client a acheté autre chose ou est reparti. */
export const DEMANDE_MS = 48 * 60 * MINUTE;
/** Rappels : dix minutes (le client attend devant le portail), puis une heure. */
const RAPPELS = [10 * MINUTE, 60 * MINUTE];

export function etapeDue(d: Suivi, maintenant = new Date()): Etape | null {
  const age = maintenant.getTime() - d.createdAt.getTime();
  if (d.status === "accepted" || d.status === "refused") {
    return d.phone && !d.clientNotifiedAt && age < DEMANDE_MS ? "client" : null;
  }
  if (d.status !== "open") return null;
  if (age >= DEMANDE_MS) return "expirer";
  // Une minute de marge : la première alerte part d'elle-même à la création.
  if (d.step === 0) return age >= MINUTE ? "alerte" : null;
  const delai = RAPPELS[d.step - 1];
  // Heure d'Abidjan (UTC) : un rappel ne réveille personne la nuit.
  const heure = maintenant.getUTCHours();
  return delai !== undefined && age >= delai && heure >= 7 && heure < 22 ? "rappel" : null;
}
