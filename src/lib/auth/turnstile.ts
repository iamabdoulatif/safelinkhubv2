import { getAppUrl } from "@/lib/net/app-url";

/**
 * Cloudflare Turnstile — contrôle anti-robot de la connexion et de l'inscription.
 *
 * INACTIF tant que TURNSTILE_SITE_KEY et TURNSTILE_SECRET_KEY ne sont pas posées
 * toutes les deux : ni cadre affiché, ni contrôle (sinon un déploiement sans clé
 * fermerait la porte à tout le monde). Avec les clés, tout doute = refus.
 */
export type TurnstileAction = "login" | "signup";

/** Clé publique à donner au formulaire, ou null si le contrôle est inactif. */
export function turnstileSiteKey(): string | null {
  const { TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY } = process.env;
  return TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY ? TURNSTILE_SITE_KEY : null;
}

/** Vérifie auprès de Cloudflare le jeton posé par le cadre dans le formulaire. */
export async function passesTurnstile(formData: FormData, action: TurnstileAction, ip: string): Promise<boolean> {
  if (!turnstileSiteKey()) return true;
  const token = formData.get("cf-turnstile-response");
  if (typeof token !== "string" || !token || token.length > 2048) return false;

  const body = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token });
  if (ip !== "unknown") body.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const r = (await res.json()) as { success?: boolean; action?: string; hostname?: string; "error-codes"?: string[] };
    if (r.success !== true) {
      // Jamais le jeton ni la clé : seulement le motif (ex. invalid-input-secret).
      console.warn(JSON.stringify({ msg: "turnstile refusé", action, codes: r["error-codes"] }));
      return false;
    }
    // Les clés d'essai de Cloudflare rendent une action et un domaine fictifs.
    if (process.env.NODE_ENV !== "production") return true;
    const host = new URL(getAppUrl()).hostname;
    return r.action === action && (r.hostname === host || Boolean(r.hostname?.endsWith(`.${host}`)));
  } catch (err) {
    console.error(JSON.stringify({ msg: "turnstile injoignable", error: err instanceof Error ? err.message : "?" }));
    return false;
  }
}
