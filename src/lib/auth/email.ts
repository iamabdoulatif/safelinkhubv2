// Transactional auth emails (account activation + password reset) sent via
// Resend. Server-only — imported exclusively by server actions. The sender
// must be a Resend-verified domain: mail.safelinkhub.io has sending enabled,
// so the default From uses it. Override with RESEND_FROM.
import { Resend } from "resend";
import type { Locale } from "@/lib/i18n/config";

const DEFAULT_FROM = "SafeLinkHub <noreply@mail.safelinkhub.io>";

// Base publique pour les liens des emails. Volontairement autonome (pas de
// dépendance à lib/net/app-url) : NEXT_PUBLIC_APP_URL est inliné au build et
// peut être vide selon l'environnement, d'où le repli sur le domaine prod.
function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://safelinkhub.io").replace(/\/+$/, "");
}

function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return new Resend(apiKey);
}

function getFrom(): string {
  return process.env.RESEND_FROM || DEFAULT_FROM;
}

// Shared, brand-light HTML shell. Kept deliberately simple (inline styles,
// table-free) — enough to render cleanly across mail clients without pulling
// in a templating dependency.
/** Gabarit commun des e-mails. Exporté pour être rendu et vérifié tel quel. */
export function layout(
  title: string,
  bodyHtml: string,
  ctaLabel: string,
  ctaUrl: string,
  english = false,
): string {
  /* Couleurs de la peau Slate, RECOPIÉES EN DUR — un client de messagerie ne
     lit ni variable CSS ni feuille externe, tout doit tenir en style inline.
     Elles suivent globals.css : --brand #D6F344, --brand-deep #3F6212,
     --slate-deep #12301D, --ink #10160F. Le moutarde #E0A82E qui traînait ici
     venait de l'ancienne direction, abandonnée depuis que toute l'application
     est en Slate. Un test relit globals.css pour qu'elles ne divergent plus. */
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#10160F;background:#FFFFFF">
    <p style="margin:0 0 20px;font-size:15px;font-weight:bold;letter-spacing:-0.03em;color:#12301D">SafeLink<span style="color:#3F6212">Hub</span></p>
    <h1 style="font-size:20px;margin:0 0 16px;color:#10160F">${title}</h1>
    ${bodyHtml}
    <p style="margin:24px 0">
      <a href="${ctaUrl}" style="display:inline-block;background:#D6F344;color:#10160F;font-weight:bold;text-decoration:none;padding:12px 24px;border:1px solid #12301D;border-radius:6px">${ctaLabel}</a>
    </p>
    <p style="font-size:13px;color:#5A6B5E;margin:16px 0 0">${english ? "If the button does not work, copy and paste this link into your browser:" : "Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur&nbsp;:"}<br>
      <a href="${ctaUrl}" style="color:#3F6212">${ctaUrl}</a>
    </p>
    <hr style="border:none;border-top:1px solid #E2E7DC;margin:24px 0">
    <p style="font-size:12px;color:#5A6B5E;margin:0">${english ? "SafeLinkHub — run your routers, sales and remote access." : "SafeLinkHub — pilotez vos routeurs, ventes et accès distants."}</p>
  </div>`;
}

/** Best-effort; returns false if Resend isn't configured or the send fails. */
export async function sendActivationEmail(
  to: string,
  name: string,
  token: string,
  locale: Locale = "fr",
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const prefix = locale === "en" ? "/en" : "";
  const url = `${appBaseUrl()}${prefix}/auth/activation?token=${encodeURIComponent(token)}`;
  const english = locale === "en";
  const html = layout(
    english ? "Activate your SafeLinkHub account" : "Activez votre compte SafeLinkHub",
    english
      ? `<p style="font-size:15px;line-height:1.6">Hello ${escapeHtml(name)},</p><p style="font-size:15px;line-height:1.6">Welcome! Confirm your email address to activate your account and access your dashboard. This link expires in 24 hours.</p>`
      : `<p style="font-size:15px;line-height:1.6">Bonjour ${escapeHtml(name)},</p><p style="font-size:15px;line-height:1.6">Bienvenue&nbsp;! Confirmez votre adresse email pour activer votre compte et accéder à votre tableau de bord. Ce lien expire dans 24&nbsp;heures.</p>`,
    english ? "Activate my account" : "Activer mon compte",
    url,
    english,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: english ? "Activate your SafeLinkHub account" : "Activez votre compte SafeLinkHub",
    html,
  });
  return !error;
}

/** Best-effort; returns false if Resend isn't configured or the send fails. */
export async function sendPasswordResetEmail(
  to: string,
  name: string,
  token: string,
  locale: Locale = "fr",
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const prefix = locale === "en" ? "/en" : "";
  const url = `${appBaseUrl()}${prefix}/auth/reinitialiser?token=${encodeURIComponent(token)}`;
  const english = locale === "en";
  const html = layout(
    english ? "Reset your password" : "Réinitialisez votre mot de passe",
    english
      ? `<p style="font-size:15px;line-height:1.6">Hello ${escapeHtml(name)},</p><p style="font-size:15px;line-height:1.6">You asked to reset your password. Click below to choose a new one. This link expires in 1 hour.</p><p style="font-size:15px;line-height:1.6">If you did not make this request, ignore this email: your password remains unchanged.</p>`
      : `<p style="font-size:15px;line-height:1.6">Bonjour ${escapeHtml(name)},</p><p style="font-size:15px;line-height:1.6">Vous avez demandé à réinitialiser votre mot de passe. Cliquez sur le bouton ci-dessous pour en choisir un nouveau. Ce lien expire dans 1&nbsp;heure.</p><p style="font-size:15px;line-height:1.6">Si vous n'êtes pas à l'origine de cette demande, ignorez cet email&nbsp;: votre mot de passe reste inchangé.</p>`,
    english ? "Choose a new password" : "Choisir un nouveau mot de passe",
    url,
    english,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: english ? "Reset your SafeLinkHub password" : "Réinitialisation de votre mot de passe SafeLinkHub",
    html,
  });
  return !error;
}

/**
 * Alerte « routeur hors ligne » envoyée à un administrateur de l'org dès qu'un
 * MikroTik perd sa liaison à SafeLinkHub (tunnel WireGuard/OpenVPN tombé).
 * Best-effort : renvoie false si Resend n'est pas configuré ou l'envoi échoue.
 */
export async function sendRouterOfflineEmail(
  to: string,
  name: string,
  routerName: string,
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const url = `${appBaseUrl()}/admin/router`;
  const safeRouter = escapeHtml(routerName);
  const html = layout(
    `⚠️ ${safeRouter} est hors ligne`,
    `<p style="font-size:15px;line-height:1.6">Bonjour ${escapeHtml(name)},</p>
     <p style="font-size:15px;line-height:1.6">Votre routeur <strong>${safeRouter}</strong> vient de perdre sa connexion à SafeLinkHub&nbsp;: son tunnel de gestion (VPN) ne répond plus. Le WiFi peut sembler fonctionner sur place, mais le routeur n'est plus pilotable à distance (ventes du portail, accès distant, synchronisation).</p>
     <p style="font-size:15px;line-height:1.6"><strong>À vérifier sur place&nbsp;:</strong> l'accès Internet réel du routeur (ouvrez un site depuis un téléphone connecté au WiFi), la box/FAI et le forfait data, l'alimentation. Un redémarrage du routeur et de la box résout la plupart des cas. Le routeur repassera « en ligne » automatiquement dès qu'il retrouve Internet.</p>`,
    "Voir mes routeurs",
    url,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: `⚠️ SafeLinkHub — ${routerName} est hors ligne`,
    html,
  });
  return !error;
}

export async function sendPortalRepairedEmail(
  to: string,
  name: string,
  routerName: string,
  details: { newDevices: number; cookieLogins: number },
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const url = `${appBaseUrl()}/admin/router`;
  const safeRouter = escapeHtml(routerName);
  const html = layout(
    `🔧 ${safeRouter} : portail relancé automatiquement`,
    `<p style="font-size:15px;line-height:1.6">Bonjour ${escapeHtml(name)},</p>
     <p style="font-size:15px;line-height:1.6">Sur <strong>${safeRouter}</strong>, ${details.newDevices} nouveaux appareils ont tenté de se connecter sans qu'un seul formulaire du portail soit soumis (${details.cookieLogins} reconnexions automatiques seulement). C'est la signature d'un portail captif qui ne s'affichait plus&nbsp;: les clients n'obtenaient plus de réponse DNS du routeur.</p>
     <p style="font-size:15px;line-height:1.6">SafeLinkHub a <strong>relancé le serveur hotspot</strong> du routeur. Les sessions sont revenues seules ; les nouveaux clients doivent revoir le portail. Si l'alerte se répète sur ce routeur, ouvrez son onglet Diagnostic.</p>`,
    "Voir mes routeurs",
    url,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: `🔧 SafeLinkHub — ${routerName} : portail relancé`,
    html,
  });
  return !error;
}

export async function sendConversionAlertEmail(
  to: string,
  name: string,
  params: { orgName: string; rate: number; threshold: number; paid: number; total: number },
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const url = `${appBaseUrl()}/admin/conversion`;
  const html = layout(
    `📉 Conversion paiement en baisse (${params.rate}%)`,
    `<p style="font-size:15px;line-height:1.6">Bonjour ${escapeHtml(name)},</p>
     <p style="font-size:15px;line-height:1.6">Hier, le taux de <strong>conversion des paiements</strong> du portail captif${params.orgName ? ` de <strong>${escapeHtml(params.orgName)}</strong>` : ""} est tombé à <strong>${params.rate}%</strong> (seuil d'alerte&nbsp;: ${params.threshold}%)&nbsp;: seulement <strong>${params.paid}</strong> paiement(s) abouti(s) sur <strong>${params.total}</strong> commande(s).</p>
     <p style="font-size:15px;line-height:1.6"><strong>À vérifier&nbsp;:</strong> les clients atteignent-ils le paiement puis abandonnent (souvent le mini-navigateur du portail captif — pensez à ouvrir dans le vrai navigateur)&nbsp;? Le moyen de paiement (Wave/Orange/MTN) fonctionne-t-il&nbsp;? Le détail par jour est dans « Conversion paiement ».</p>`,
    "Voir la conversion",
    url,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: `📉 SafeLinkHub — conversion paiement à ${params.rate}% hier`,
    html,
  });
  return !error;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

/**
 * Invitation à rejoindre une organisation existante. Distincte de
 * `sendActivationEmail`, qui accompagne la création d'un compte : ici le
 * destinataire rejoint un compte qui existe déjà.
 */
export async function sendOrgInvitationEmail(
  to: string,
  inviterName: string,
  token: string,
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const url = `${appBaseUrl()}/auth/rejoindre/${token}`;
  const invitant = inviterName ? `${inviterName} vous` : "Vous";
  const html = layout(
    "Rejoignez un compte SafeLinkHub",
    `<p style="margin:0 0 12px">${invitant} invite à rejoindre son espace SafeLinkHub.</p>
     <p style="margin:0">Ce lien est valable 7 jours et ne sert qu'une fois.</p>`,
    "Rejoindre le compte",
    url,
  );
  const { error } = await resend.emails.send({
    from: getFrom(),
    to,
    subject: "Invitation à rejoindre un compte SafeLinkHub",
    html,
  });
  return !error;
}

/**
 * Notification du flux de retrait (payout-flow.ts) : demande programmée, à
 * approuver, versée, échouée, refusée. `lines` est du texte brut (échappé ici).
 * Best-effort : false si Resend n'est pas configuré ou l'envoi échoue.
 */
export async function sendPayoutEmail(
  to: string | string[],
  subject: string,
  title: string,
  lines: string[],
  ctaLabel: string,
  ctaPath: string,
): Promise<boolean> {
  const resend = getResend();
  if (!resend) return false;
  const html = layout(
    escapeHtml(title),
    lines.map((l) => `<p style="font-size:15px;line-height:1.6">${escapeHtml(l)}</p>`).join(""),
    ctaLabel,
    `${appBaseUrl()}${ctaPath}`,
  );
  const { error } = await resend.emails.send({ from: getFrom(), to, subject: `SafeLinkHub — ${subject}`, html });
  return !error;
}
