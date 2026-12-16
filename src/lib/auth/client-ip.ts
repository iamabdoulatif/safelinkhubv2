import { BlockList, isIP } from "node:net";
import { headers } from "next/headers";

/* Prod = Cloudflare → Traefik → app. Traefik (sans trustedIPs) réécrit
   X-Forwarded-For avec l'adresse qui lui parle : un nœud Cloudflare, pas le
   client. Tous les acheteurs d'une même région partageaient donc une seule
   « IP » — et les compteurs anti-abus (paiement portail, verrou de connexion)
   se vidaient pour tout le SaaS d'un coup (02/12/2026, 10 paiements/h pour
   des centaines de clients). La vraie IP est dans CF-Connecting-IP ; on ne la
   croit que si la requête vient bien d'un nœud Cloudflare, sinon n'importe
   qui l'usurperait en tapant l'origine en direct.
   Plages : https://www.cloudflare.com/ips/ */
const CLOUDFLARE = new BlockList();
for (const cidr of [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
  "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
]) {
  const [net, prefix] = cidr.split("/");
  CLOUDFLARE.addSubnet(net, Number(prefix));
}
// Cloudflare joint l'origine en v4 (DNS A seul) : seul ce saut est vérifié ;
// l'IP client, elle, peut être v4 ou v6.
export function isCloudflareIp(ip: string): boolean {
  return isIP(ip) === 4 && CLOUDFLARE.check(ip);
}

/** IP du client à partir des en-têtes (pur, testable). */
export function clientIpFromHeaders(h: { get(name: string): string | null }): string {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "";
  const cf = h.get("cf-connecting-ip")?.trim() ?? "";
  if (cf && isIP(cf) && isCloudflareIp(forwarded)) return cf;
  return forwarded || "unknown";
}

export async function getClientIp(): Promise<string> {
  return clientIpFromHeaders(await headers());
}
