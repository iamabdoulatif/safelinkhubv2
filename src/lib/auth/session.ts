import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { can, isMemberRole, type Capability } from "./roles";
import { cookies, headers } from "next/headers";

const COOKIE_NAME = "safelinkhub_session";
const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7;

const MFA_PENDING_COOKIE_NAME = "safelinkhub_mfa_pending";
const MFA_PENDING_DURATION_SECONDS = 5 * 60;
/** Audience des jetons « mot de passe OK, second facteur attendu ». */
export const MFA_AUDIENCE = "mfa";

function getSecretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(secret);
}

export type SessionPayload = {
  userId: string;
  orgId: string;
  email: string;
  name: string;
  role: string;
};

// Nom du cookie + options + constructeur de jeton exposés pour les Route
// Handlers (ex. activation par formulaire HTML) qui doivent poser le cookie
// directement sur leur NextResponse plutôt que via cookies() de next/headers.
import { AUTH_HINT_COOKIE_NAME } from "./auth-hint";

export const SESSION_COOKIE_NAME = COOKIE_NAME;
/** Options du cookie-indice (non httpOnly) — même portée/durée que la session. */
export function authHintCookieOptions() {
  return { httpOnly: false, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: SESSION_DURATION_SECONDS };
}
export const SESSION_COOKIE_MAX_AGE = SESSION_DURATION_SECONDS;
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  };
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getSecretKey());
}

export async function createSession(payload: SessionPayload) {
  const token = await createSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, sessionCookieOptions());
  cookieStore.set(AUTH_HINT_COOKIE_NAME, "1", authHintCookieOptions());
}

// Sur globalThis : Next peut charger ce module dans plusieurs bundles, et un
// second exemplaire ne verrait pas le compte posé par le premier.
const partage = globalThis as typeof globalThis & { __slhActeur?: AsyncLocalStorage<string> };
const acteur = (partage.__slhActeur ??= new AsyncLocalStorage<string>());

/**
 * Exécute un travail du serveur AU NOM d'un compte, sans navigateur (auto-setup
 * lancé après l'accord). Le compte est relu en base : un membre retiré ou
 * rétrogradé n'installe plus rien.
 * Ne jamais l'appeler avec un identifiant venu du client.
 */
export function runAsUser<T>(userId: string, work: () => Promise<T>): Promise<T> {
  return acteur.run(userId, work);
}

export async function getSession(): Promise<SessionPayload | null> {
  const actingAs = acteur.getStore();
  if (actingAs) {
    const account = await loadAccount(actingAs);
    if (!account || !isMemberRole(account.role)) return null;
    return { userId: actingAs, orgId: account.orgId, email: account.email, name: account.name, role: account.role };
  }
  const cookieStore = await cookies();
  // Navigateur : cookie. Application mobile : même jeton, en en-tête
  // « Authorization: Bearer » (voir app/api/mobile/v1). Un seul contrôle, donc
  // les mêmes droits partout.
  const token = cookieStore.get(COOKIE_NAME)?.value ?? (await bearerToken());
  if (!token) return null;
  const read = await readSessionToken(token);
  if (!read) return null;

  /* Un jeton signé reste valable 7 jours : seul, il survivrait au changement
     de mot de passe, au retrait d'un membre et à la perte d'un rôle. Le compte
     est donc relu à chaque requête, et c'est LUI qui dit l'organisation et le
     rôle — jamais le jeton. */
  const account = await loadAccount(read.session.userId);
  if (!account || isSessionRevoked(read.issuedAt, account.sessionsValidFrom)) return null;
  // Les revendeurs (role « agent ») n'ont pas accès à l'espace client.
  if (!isMemberRole(account.role)) return null;
  return {
    userId: read.session.userId,
    orgId: account.orgId,
    email: account.email,
    name: account.name,
    role: account.role,
  };
}

/** Une seule lecture par rendu, quel que soit le nombre d'appels à getSession. */
const loadAccount = cache(async (userId: string) => {
  const [row] = await getDb()
    .select({
      orgId: users.orgId,
      email: users.email,
      name: users.name,
      role: users.role,
      sessionsValidFrom: users.sessionsValidFrom,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
});

/**
 * Jeton émis AVANT la coupure (mot de passe changé, double authentification
 * activée) ? `iat` est en secondes pleines : on compare à la seconde, sinon la
 * session rouverte juste après la coupure se révoquerait elle-même.
 */
export function isSessionRevoked(issuedAt: number, validFrom: Date | null): boolean {
  return validFrom !== null && issuedAt < Math.floor(validFrom.getTime() / 1000);
}

async function bearerToken(): Promise<string | null> {
  const auth = (await headers()).get("authorization");
  const match = auth?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

/**
 * Vérifie un jeton de SESSION. Refuse le jeton « MFA en attente » : signé avec
 * la même clé et porteur des mêmes champs, il valait jusqu'ici une session
 * complète si on le recopiait dans le cookie — le second facteur était alors
 * contournable. Il porte désormais `aud: "mfa"` (et `callback` pour ceux déjà
 * émis), et ne passe plus ici.
 */
export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  return (await readSessionToken(token))?.session ?? null;
}

async function readSessionToken(
  token: string,
): Promise<{ session: SessionPayload; issuedAt: number } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (payload.aud === MFA_AUDIENCE || "callback" in payload) return null;
    // D'autres jetons sont signés avec la même clé (aperçus de portail…) : sans
    // identifiant de compte, ce n'est pas une session.
    if (typeof payload.userId !== "string") return null;
    return {
      session: {
        userId: payload.userId,
        orgId: String(payload.orgId),
        email: String(payload.email),
        name: String(payload.name),
        role: String(payload.role),
      },
      issuedAt: payload.iat ?? 0,
    };
  } catch {
    return null;
  }
}

/** "superadmin" is a strict superset of "admin" — same access everywhere
 * "admin" is required, plus the billing bypasses in lib/billing. */
export function isAdminRole(role: string | undefined): boolean {
  return role === "admin" || role === "superadmin";
}

export function isSuperAdmin(role: string | undefined): boolean {
  return role === "superadmin";
}

export async function requireAdminSession(): Promise<SessionPayload | null> {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) return null;
  return session;
}

/**
 * Session dont le rôle porte la capacité demandée.
 *
 * `requireAdminSession` garde son sens — administrateur complet — pour que
 * l'arrivée des rôles Éditeur/Lecteur/Agent n'ouvre RIEN par accident : une
 * écriture qu'on n'a pas explicitement rouverte reste réservée à l'admin.
 */
export async function requireCapability(
  capability: Capability,
): Promise<SessionPayload | null> {
  const session = await getSession();
  if (!session || !can(session.role, capability)) return null;
  return session;
}

export async function destroySession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
  cookieStore.delete(AUTH_HINT_COOKIE_NAME);
}

export type MfaPendingPayload = SessionPayload & { callback: string };

/**
 * Issued once the password check passes for an MFA-enrolled account, in
 * place of the real session — proves "knows the password" without granting
 * access until a valid TOTP/backup code follows. Five-minute lifetime, its
 * own cookie so it can never be mistaken for (or silently upgraded into) a
 * real session.
 */
export async function signMfaPendingToken(payload: MfaPendingPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(MFA_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${MFA_PENDING_DURATION_SECONDS}s`)
    .sign(getSecretKey());
}

/** Lit un jeton « MFA en attente » (cookie web ou corps de requête mobile). */
export async function verifyMfaPendingToken(token: string): Promise<MfaPendingPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { audience: MFA_AUDIENCE });
    return payload as unknown as MfaPendingPayload;
  } catch {
    return null;
  }
}

export async function createMfaPendingToken(payload: MfaPendingPayload) {
  const token = await signMfaPendingToken(payload);

  const cookieStore = await cookies();
  cookieStore.set(MFA_PENDING_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MFA_PENDING_DURATION_SECONDS,
  });
}

export async function getMfaPendingToken(): Promise<MfaPendingPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(MFA_PENDING_COOKIE_NAME)?.value;
  return token ? verifyMfaPendingToken(token) : null;
}

export async function clearMfaPendingToken() {
  const cookieStore = await cookies();
  cookieStore.delete(MFA_PENDING_COOKIE_NAME);
}

export { COOKIE_NAME };
