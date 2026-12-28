/** Les accès que l'agent sait remettre. « FTP » passe à distance par SFTP. */
export const ACCES = {
  mikhmon: {
    label: "MikHmon",
    service: "mikhmon",
    local: "Sur place, depuis le Wi-Fi du routeur : http://10.0.0.1:8087",
    inconnu: "Mot de passe non enregistré ici : il a été choisi dans MikHmon. Vous pouvez en remettre un neuf depuis la fiche du routeur : onglet Santé, Entretien, Identifiants.",
  },
  winbox: {
    label: "WinBox",
    service: "winbox",
    local: "Sur place : WinBox, onglet Neighbors, puis l'adresse MAC du routeur.",
    inconnu: "Mot de passe non enregistré ici : essayez celui de l'étiquette, ou celui que vous avez choisi.",
  },
  webfig: {
    label: "WebFig",
    service: "webfig",
    local: null,
    inconnu: "Mot de passe non enregistré ici : essayez celui de l'étiquette, ou celui que vous avez choisi.",
  },
  ftp: {
    label: "Fichiers (SFTP)",
    service: "ssh",
    local: "Dans FileZilla : protocole SFTP, pas FTP.",
    inconnu: "Mot de passe non enregistré ici : essayez celui de l'étiquette, ou celui que vous avez choisi.",
  },
} as const;
export type AccesKind = keyof typeof ACCES;
export const isAcces = (value: unknown): value is AccesKind => typeof value === "string" && Object.hasOwn(ACCES, value);
