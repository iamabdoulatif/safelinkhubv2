import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

test("login redirects only to internal admin callbacks", async () => {
  const source = await readFile(new URL("../src/lib/auth/actions.ts", import.meta.url), "utf8");

  assert.match(source, /safeCallbackPath/);
  assert.match(source, /callback\.startsWith\("\/admin"\)/);
  assert.doesNotMatch(source, /redirect\(callback \|\| "\/admin"\)/);
});

test("admin layout rejects sessions that are not members of the org", async () => {
  /* La porte s'ouvre désormais aux Éditeurs, Agents de vente et Lecteurs
     (isMemberRole) et non plus aux seuls administrateurs — mais elle reste une
     PORTE : entrer n'accorde rien, chaque action garde sa propre capacité.
     Le test ci-dessous vérifie précisément qu'aucun rôle inconnu ne passe. */
  const source = await readFile(new URL("../src/app/admin/layout.tsx", import.meta.url), "utf8");

  assert.match(source, /!isMemberRole\(session\.role\)/);
  assert.match(source, /redirect\("\/auth\/login\?callback=\/admin"\)/);

  const roles = await readFile(new URL("../src/lib/auth/roles.ts", import.meta.url), "utf8");
  // isMemberRole n'admet QUE les rôles connus : une valeur écrite à la main en
  // base ("owner", "") ne doit pas ouvrir l'administration.
  assert.match(roles, /role === "superadmin" \|\| \(typeof role === "string" && isRole\(role\)\)/);
});

test("admin layout opts out of build-time prerender before reading session and database", async () => {
  const source = await readFile(new URL("../src/app/admin/layout.tsx", import.meta.url), "utf8");

  assert.match(source, /import \{ connection \} from "next\/server"/);
  assert.ok(
    source.indexOf("await connection()") < source.indexOf("getSession()"),
    "request-time rendering must be declared before session/database reads",
  );
});

test("auth layout opts out of build-time prerender for session-aware auth pages", async () => {
  const source = await readFile(new URL("../src/app/auth/layout.tsx", import.meta.url), "utf8");

  assert.match(source, /import \{ connection \} from "next\/server"/);
  assert.match(source, /await connection\(\)/);
});

test("isAdminRole accepts admin and superadmin, rejects everything else", async () => {
  const source = await readFile(new URL("../src/lib/auth/session.ts", import.meta.url), "utf8");

  assert.match(source, /role === "admin" \|\| role === "superadmin"/);
  assert.match(source, /export function isSuperAdmin/);
});

test("package actions require the packages capability and validate finite numeric fields", async () => {
  const source = await readFile(new URL("../src/lib/packages/actions.ts", import.meta.url), "utf8");

  assert.match(source, /requireCapability\("packages"\)/);
  assert.match(source, /Number\.isFinite\(durationValue\)/);
  assert.match(source, /Number\.isFinite\(price\)/);
  assert.match(source, /Number\.isFinite\(uploadMbps\)/);
  assert.match(source, /Number\.isFinite\(downloadMbps\)/);
});

test("voucher generation verifies package ownership before insert", async () => {
  const actions = await readFile(new URL("../src/lib/vouchers/actions.ts", import.meta.url), "utf8");
  const source = await readFile(new URL("../src/lib/vouchers/provision.ts", import.meta.url), "utf8");

  assert.match(actions, /requireCapability\("tickets"\)/);
  assert.match(source, /eq\(packages\.orgId, session\.orgId\)/);
  assert.match(source, /Forfait introuvable/);
});

test("portal payment creation atomically claims a pending order before calling GeniusPay", async () => {
  const source = await readFile(
    new URL("../src/app/api/portal/[slug]/pay/route.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /payment_initiating/);
  assert.match(source, /isNull\(portalOrders\.paymentReference\)/);
  assert.ok(
    source.indexOf('status: "payment_initiating"') < source.indexOf("createOrgPayment(creds"),
    "the order must be claimed before the external payment is created",
  );
  assert.match(source, /paymentReference: portalOrders\.paymentReference/);
});

test("marketing analytics IDs are validated and escaped before script injection", async () => {
  const actions = await readFile(new URL("../src/lib/marketing/actions.ts", import.meta.url), "utf8");
  const scripts = await readFile(
    new URL("../src/components/analytics/AnalyticsScripts.tsx", import.meta.url),
    "utf8",
  );

  assert.match(actions, /validateMarketingId/);
  assert.match(actions, /ga4MeasurementId/);
  assert.match(actions, /adsenseClientId/);
  assert.match(scripts, /JSON\.stringify/);
  assert.doesNotMatch(scripts, /gtag\('config','\$\{ga4MeasurementId\}'\)/);
  assert.doesNotMatch(scripts, /fbq\('init','\$\{metaPixelId\}'\)/);
});

test("public contact and testimonial submissions enforce IP rate limits", async () => {
  const contact = await readFile(new URL("../src/lib/contact/actions.ts", import.meta.url), "utf8");
  const testimonials = await readFile(new URL("../src/lib/testimonials/actions.ts", import.meta.url), "utf8");
  const limiter = await readFile(new URL("../src/lib/public-rate-limit.ts", import.meta.url), "utf8");

  assert.match(contact, /enforcePublicSubmissionRateLimit\("contact"\)/);
  assert.match(testimonials, /enforcePublicSubmissionRateLimit\("testimonial"\)/);
  assert.match(limiter, /PUBLIC_SUBMISSION_WINDOW_MINUTES/);
  assert.match(limiter, /publicSubmissionAttempts/);
});

test("global responses include baseline browser security headers", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");

  assert.match(config, /Strict-Transport-Security/);
  assert.match(config, /Content-Security-Policy/);
  assert.match(config, /X-Frame-Options/);
  assert.match(config, /X-Content-Type-Options/);
});

test("public portal actions apply abuse limits before costly work", async () => {
  const limiter = await readFile(new URL("../src/lib/public-rate-limit.ts", import.meta.url), "utf8");
  const routes = await Promise.all([
    "initiate",
    "pay",
    "otp/send",
    "ticket-sms",
    "rebuy",
    "wave-prepare",
    "lane",
  ].map((route) => readFile(new URL(`../src/app/api/portal/[slug]/${route}/route.ts`, import.meta.url), "utf8")));

  assert.match(limiter, /portal_order/);
  assert.match(limiter, /portal_payment/);
  assert.match(limiter, /portal_sms/);
  for (const source of routes) assert.match(source, /enforcePublicSubmissionRateLimit/);
});

test("Next build does not depend on fetching Google Fonts at build time", async () => {
  const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  const globals = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");

  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.match(globals, /--font-syne:/);
  assert.match(globals, /--font-instrument-sans:/);
  assert.match(globals, /--font-geist-mono:/);
  assert.match(config, /turbopack:\s*\{/);
  assert.match(config, /root:/);
});

test("marketing settings fall back safely when DATABASE_URL is absent during local build", async () => {
  const source = await readFile(new URL("../src/lib/marketing/queries.ts", import.meta.url), "utf8");

  assert.match(source, /if \(!process\.env\.DATABASE_URL\) return EMPTY/);
});

test("public testimonials fall back safely when DATABASE_URL is absent during local build", async () => {
  const source = await readFile(new URL("../src/lib/testimonials/queries.ts", import.meta.url), "utf8");

  assert.match(source, /if \(!process\.env\.DATABASE_URL\) return \[\]/);
});

/** Corps d'une fonction exportée (jusqu'à l'export suivant). */
async function actionBody(path, name) {
  const source = await readFile(new URL(`../src/lib/${path}`, import.meta.url), "utf8");
  const start = source.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} introuvable dans ${path}`);
  const end = source.indexOf("\nexport ", start + 1);
  return source.slice(start, end === -1 ? undefined : end);
}

test("un client ne peut pas créditer son propre solde sans payer", async () => {
  for (const [path, name] of [
    ["wallet/actions.ts", "addWalletFunds"],
    ["wallet/actions.ts", "updateWalletTransaction"],
    ["safecoin/actions.ts", "addSafecoinFundsManually"],
    ["safecoin/actions.ts", "updateSafecoinEntry"],
  ]) {
    const body = await actionBody(path, name);
    const guard = body.indexOf("if (!isSuperAdmin(session.role))");
    assert.ok(guard > 0, `${name} doit être réservée au superadmin`);
    assert.ok(guard < body.indexOf("getDb()") || !body.includes("getDb()"), `${name} : la garde précède l'écriture`);
  }
});

test("les actions destructrices exigent la capacité, pas seulement une session", async () => {
  for (const [path, name, capability] of [
    ["organizations/actions.ts", "deleteOrganization", "members"],
    ["agents/actions.ts", "createAgent", "members"],
    ["mikrotik/actions.ts", "deleteRouter", "routers"],
    ["mikrotik/actions.ts", "resetRouterConfiguration", "routers"],
    ["mikrotik/actions.ts", "getMikhmonAdminCredentials", "routers"],
    ["mikrotik/backup-actions.ts", "deleteBackup", "routers"],
    ["sms/actions.ts", "saveSmsGateway", "settings"],
  ]) {
    assert.match(await actionBody(path, name), new RegExp(`requireCapability\\("${capability}"\\)`), name);
  }
});

test("changer de mot de passe ou poser la MFA déconnecte les autres appareils", async () => {
  for (const name of ["resetPassword", "changePassword", "confirmMfaEnrollment"]) {
    assert.match(await actionBody("auth/actions.ts", name), /sessionsValidFrom: new Date\(\)/, name);
  }
  // Les e-mails envoyables sans être connecté sont limités par IP et par compte.
  for (const name of ["requestPasswordReset", "resendActivation"]) {
    const body = await actionBody("auth/actions.ts", name);
    assert.match(body, /enforcePublicSubmissionRateLimit\("auth_email"\)/, name);
    assert.match(body, /canResendEmail\(/, name);
  }
});
