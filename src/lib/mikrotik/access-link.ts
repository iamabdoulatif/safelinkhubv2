/** Adresse publique et lien d'ouverture d'un accès distant. */
export function buildAccessLink(
  service: string,
  host: string | null,
  port: number,
  username: string | null,
  cloudDomain: string | null,
) {
  if (service === "mikhmon" && cloudDomain) {
    return { publicAddress: cloudDomain, accessUrl: `https://${cloudDomain}` };
  }
  if (!host) return { publicAddress: null, accessUrl: null };
  const publicAddress = `${host}:${port}`;
  if (service === "webfig" || service === "mikhmon") {
    return { publicAddress, accessUrl: `https://${publicAddress}` };
  }
  if (service === "ssh") {
    const user = username ? `${encodeURIComponent(username)}@` : "";
    return { publicAddress, accessUrl: `sftp://${user}${publicAddress}` };
  }
  return { publicAddress, accessUrl: `winbox://${publicAddress}` };
}
