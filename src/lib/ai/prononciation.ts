/**
 * Les noms d'ici, pour que Noura les dise et les entende bien. Pour lui en
 * apprendre un, ajouter une ligne : le nom, et si la lecture française le
 * déforme, comment l'écrire pour qu'il soit bien lu. L'écran garde toujours la
 * vraie orthographe.
 */
const NOMS: Record<string, string | null> = {
  Hadja: "Adjah",
  Adja: "Adjah",
  "Attécoubé": "Atté-coubé",
  Brounon: "Brou-non",
  Treichville: "Trécheville",
  "Port-Bouët": "Port-Bouette",
  HSPT: "hotspot",
  // Bien lus ; ici pour que le micro les reconnaisse.
  Abobo: null, "Adjamé": null, Anyama: null, Bingerville: null, "Bouaké": null, Cocody: null, Daloa: null, Koumassi: null, Marcory: null,
  "San-Pédro": null, Songon: null, Yamoussoukro: null, Yopougon: null,
};
/** Donnés en indice à la transcription. */
export const NOMS_LOCAUX = Object.keys(NOMS);

const plat = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DITS = new Map(Object.entries(NOMS).flatMap(([nom, dit]) => (dit ? [[plat(nom), dit] as const] : [])));
/** Ceux-là s'épellent. Tout autre mot en capitales est un nom de zone : lu tel quel, il serait épelé aussi. */
const SIGLES = new Set(["DHCP", "HTTP", "HTTPS", "SSID", "VLAN", "WLAN", "CGNAT", "PPPOE", "IMEI"]);

/** « HSPT-ADJA » → « hotspot Adjah » : avec ou sans accent, en capitales ou non. */
export function prononcer(texte: string): string {
  return texte
    .normalize("NFC")
    .replace(/\bHSPT[-_]/gi, "HSPT ")
    .replace(/(?<![\p{L}\p{N}])port-bou[eë]t(?![\p{L}\p{N}])/giu, DITS.get("port-bouet")!)
    .replace(/(?<![\p{L}\p{N}])\p{L}{4,}(?![\p{L}\p{N}])/gu, (mot) => {
      const dit = DITS.get(plat(mot));
      if (dit) return dit;
      return mot === mot.toUpperCase() && !SIGLES.has(mot) ? mot[0] + mot.slice(1).toLowerCase() : mot;
    });
}
