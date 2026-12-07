// Côte d'Ivoire (numéros à 10 chiffres depuis 2021) : les 2 premiers chiffres
// désignent l'opérateur. Un paiement Moov/MTN/Orange débite le numéro saisi :
// payer « Moov » avec un 07 (Orange) est refusé par l'opérateur en ~15 s
// (« Paiement non abouti », MOSQUEE-ADJA 07/12/2026). On le dit AVANT.
// ponytail: CI seulement ; autres pays = pas de contrôle (null).

const PREFIX: Record<string, { prefix: string; label: string }> = {
  orange_money: { prefix: "07", label: "Orange Money" },
  mtn_money: { prefix: "05", label: "MTN MoMo" },
  moov_money: { prefix: "01", label: "Moov Money" },
};

/** Moyen (orange_money/mtn_money/moov_money) d'un numéro ivoirien international, sinon null. */
export function ciOperatorOfPhone(intl: string): string | null {
  const d = intl.replace(/[^0-9]/g, "");
  if (!/^225[0-9]{10}$/.test(d)) return null;
  return Object.keys(PREFIX).find((m) => PREFIX[m].prefix === d.slice(3, 5)) ?? null;
}

/** Message si le numéro n'appartient pas à l'opérateur choisi, sinon null. */
export function phoneOperatorMismatch(method: string, intl: string): string | null {
  const want = PREFIX[method];
  const got = ciOperatorOfPhone(intl);
  if (!want || !got || got === method) return null;
  const local = intl.replace(/[^0-9]/g, "").slice(3);
  return `Le ${local} est un numéro ${PREFIX[got].label.split(" ")[0]} : pour payer par ${want.label}, saisissez votre numéro ${want.label.split(" ")[0]} (${want.prefix}…).`;
}
