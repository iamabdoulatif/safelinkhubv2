import { decryptSecret, encryptSecret } from "./crypto";

type Kind = "snapshot" | "binary";
const prefix = "slh:backup:1:";
const codec = { encrypt: encryptSecret, decrypt: decryptSecret };

// Le contexte est dans le message authentifié. Le préfixe distingue les
// anciens blobs base64, qui ne contiennent jamais de deux-points.
export function sealBackup(data: string, orgId: string, kind: Kind, crypto = codec) {
  return prefix + crypto.encrypt(prefix + kind + ":" + orgId + ":" + data);
}

export function openBackup(data: string, orgId: string, kind: Kind, crypto = codec) {
  if (!data.includes(":")) return data;
  if (!data.startsWith(prefix)) throw new Error("Version de sauvegarde inconnue.");
  const plain = crypto.decrypt(data.slice(prefix.length));
  const context = prefix + kind + ":" + orgId + ":";
  if (!plain.startsWith(context)) throw new Error("Contexte de sauvegarde invalide.");
  return plain.slice(context.length);
}

// Lecture d'abord. Aucune écriture versionnée pendant le déploiement initial.
export function encodeBackup(data: string, orgId: string, kind: Kind) {
  return process.env.SLH_BACKUP_ENVELOPE_WRITE === "1" ? sealBackup(data, orgId, kind) : data;
}
