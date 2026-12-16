"use client";

// Sonde /api/portal/[slug]/status (même origine) après le paiement et affiche
// le code d'accès WiFi dès qu'il est prêt. Fonctionne dans l'onglet du checkout,
// indépendamment de l'onglet du portail (qui, lui, auto-soumet le login routeur).

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, Loader2, MessageSquareText, Plus, Wifi } from "lucide-react";
import { SLATE_PORTAL_THEME, portalCssVars, type PortalTheme } from "@/lib/portal/theme";
import styles from "../PortalExperience.module.css";
import { Stepper } from "../Stepper";
import { isCaptiveBrowser, waveAppHref, waveQrHref } from "@/lib/portal/browser-href";

/** Secondes avant l'auto-connexion du téléphone avec son code. */
const AUTO_CONNECT_DELAY_S = 5;

type Phase = "loading" | "processing" | "fulfilled" | "failed";

// Charte safelinkhub.io (peau « Slate », globals.css) : lime + encre, blanc,
// bordures épaisses, aplats opaques — pas de dégradé, pas d'ombre, angles droits.
const INK = "#10160F";
const INK_SOFT = "#5A625A";
const PAPER = "#FFFFFF";
const CLAY = "#F3F6EF";
const BRAND = "#D6F344";
const OK = "#15803D";
const ERR = "#C2410C";
const MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', monospace";

/** URL de login du hotspot avec le code en identifiant + mot de passe. Le
 * profil active http-pap → authentification directe, sans md5/chap. `dst`
 * renvoie vers la page d'état du hotspot après connexion. */
function buildConnectUrl(loginUrl: string, code: string): string {
  const url = new URL(loginUrl);
  url.searchParams.set("username", code);
  url.searchParams.set("password", code);
  url.searchParams.set("dst", loginUrl.replace(/\/login$/, "/status"));
  return url.toString();
}


export default function PaidStatus({
  isError,
  orderId,
  slug,
  theme,
  lane = false,
  smsSent: laneSmsSent = false,
  payUrl,
}: {
  isError: boolean;
  orderId: string;
  slug: string;
  theme?: PortalTheme;
  /** Voie de paiement ouverte (mini-navigateur captif) : l'app Wave a du
   * réseau 15 min ; consignes pour sortir de la fenêtre Wi-Fi. */
  lane?: boolean;
  smsSent?: boolean;
  payUrl?: string;
}) {
  const [linkCopied, setLinkCopied] = useState(false);
  const waveHref = payUrl ? waveAppHref(payUrl) : null;
  const waveQr = payUrl ? waveQrHref(payUrl) : null;
  // Fenêtre « Wi-Fi captif » iOS : elle REFUSE toute adresse `wave:` (« la
  // redirection vers des adresses commençant par wave: est impossible »,
  // RUE-NICOLAS 12/10/2026) — et donc aussi qr.pay.wave.com, qui fait la même
  // redirection. Là, on ne tente rien : on guide vers ✓ puis SMS / Safari.
  // Hors fenêtre captive (Safari, Chrome), un tap de moins : Wave s'ouvre
  // d'office, comme le fait pay.wave.com.
  const [inCaptive, setInCaptive] = useState(true);
  useEffect(() => {
    const captive = isCaptiveBrowser(navigator.userAgent || "");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInCaptive(captive);
    if (!lane || !waveHref || captive) return;
    const t = setTimeout(() => {
      window.location.href = waveHref;
    }, 600);
    return () => clearTimeout(t);
  }, [lane, waveHref]);
  function copyPayUrl() {
    if (!payUrl) return;
    const done = () => {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2500);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(payUrl).then(done).catch(() => fallbackCopy(payUrl) && done());
    } else if (fallbackCopy(payUrl)) {
      done();
    }
  }
  const canPoll = Boolean(orderId && slug) && !isError;
  const [phase, setPhase] = useState<Phase>(isError ? "failed" : canPoll ? "loading" : "processing");
  // Passe à true si le paiement n'est toujours pas confirmé après ~25 s : on
  // arrête d'afficher un spinner sans fin et on propose une action claire
  // (« Retrouver mon code » par numéro, ou recommencer). Un paiement mobile
  // money non abouti / abandonné laissait sinon l'écran tourner ~8 min.
  const [slowWait, setSlowWait] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  // true ⇒ le fournisseur SMS a accepté l'envoi automatique. Sinon, le bouton
  // permet au client de demander un nouvel essai.
  const [smsSent, setSmsSent] = useState(false);
  const [copied, setCopied] = useState(false);
  // État du bouton « Recevoir par SMS » : idle | sending | sent | error.
  const [smsState, setSmsState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [smsError, setSmsError] = useState("");
  // URL de login du hotspot du routeur (renvoyée par /status à l'honneur) →
  // bouton d'auto-connexion. null quand le routeur n'a pas d'instantané
  // exploitable : on n'affiche alors que la saisie manuelle du code.
  const [loginUrl, setLoginUrl] = useState<string | null>(null);
  // « Acheter un autre ticket » : rachat en un tap pour un autre téléphone
  // (même numéro déjà vérifié). idle | loading | error.
  const [rebuyState, setRebuyState] = useState<"idle" | "loading" | "error">("idle");
  const [rebuyError, setRebuyError] = useState("");
  // Échec : retour au CHOIX du moyen, si on vient de la page de paiement d'une
  // AUTRE commande (copie préparée) — l'originale y est encore payable. Sinon
  // (même commande, désormais échouée), ce lien bouclerait sur cet écran.
  const [retryUrl, setRetryUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      const r = new URL(document.referrer);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (r.origin === window.location.origin && r.pathname === "/portal/pay" && r.searchParams.get("orderId") !== orderId) setRetryUrl(r.href);
    } catch {
      /* pas de provenance exploitable */
    }
  }, [orderId]);

  useEffect(() => {
    if (!canPoll) return;
    let active = true;
    let tries = 0;
    // ~25 min de suivi (au-delà de 40 sondages : un toutes les 4 s). Avant :
    // 150 sondages (~8 min) puis la page se figeait sans jamais afficher le
    // code d'un paiement confirmé tard.
    const max = 400;
    // Cadence ADAPTATIVE : le client vient de payer, on sonde vite pour afficher
    // le code au plus tôt (1,2 s au début), puis on ralentit si l'attente se
    // prolonge (économie serveur). Avant : 4 s fixes → le code « tardait ».
    const delayFor = (n: number) => (n < 20 ? 1200 : n < 40 ? 2500 : 4000);

    let inFlight = false;
    async function tick() {
      if (!active || inFlight) return;
      tries += 1;
      inFlight = true;
      try {
        const res = await fetch(
          `/api/portal/${encodeURIComponent(slug)}/status?orderId=${encodeURIComponent(orderId)}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as {
          status?: string;
          code?: string;
          error?: string;
          loginUrl?: string | null;
          smsSent?: boolean;
        };
        if (!active) return;
        if (data.status === "fulfilled") {
          if (data.code) setCode(data.code);
          if (data.loginUrl) setLoginUrl(data.loginUrl);
          if (data.smsSent === true) {
            setSmsSent(true);
            setSmsState("sent");
          }
          setPhase("fulfilled");
          return;
        }
        if (data.status === "failed") {
          setError(data.error || "Paiement échoué.");
          setPhase("failed");
          return;
        }
        setPhase("processing");
        // Toujours pas confirmé après ~14 sondages (~25 s) → mode « ça traîne » :
        // on propose une action au lieu du spinner infini.
        // En voie Wave, le client est parti payer dans l'app : on lui laisse
        // ~2 min avant de parler de retard (sinon le message tombe pendant
        // qu'il valide encore dans Wave).
        if (tries >= (lane ? 50 : 14) && active) setSlowWait(true);
      } catch {
        // Erreur transitoire : on continue de sonder.
      } finally {
        inFlight = false;
      }
      if (active && tries < max) {
        timer = setTimeout(tick, delayFor(tries));
      }
    }

    let timer = setTimeout(tick, 400);
    // Retour depuis l'app Wave / Orange / MTN : le navigateur était en pause,
    // on sonde TOUT DE SUITE au lieu d'attendre le prochain tour (jusqu'à 4 s).
    const resume = () => {
      if (document.visibilityState !== "visible" || !active) return;
      clearTimeout(timer);
      timer = setTimeout(tick, 0);
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [canPoll, orderId, slug, lane]);

  // « Recevoir par SMS » : réessaie l'envoi au numéro de la commande si le
  // client n'a pas reçu le message automatique.
  async function requestSms() {
    if (!orderId || smsState === "sending" || smsState === "sent") return;
    setSmsState("sending");
    setSmsError("");
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/ticket-sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = (await res.json()) as { sent?: boolean; error?: string };
      if (!res.ok || !data.sent) throw new Error(data.error || "Envoi impossible.");
      setSmsState("sent");
      setSmsSent(true);
    } catch (e) {
      setSmsState("error");
      setSmsError(e instanceof Error ? e.message : "Envoi impossible.");
    }
  }

  // « Acheter un autre ticket » : clone la commande courante (même numéro déjà
  // vérifié, même forfait) en un nouveau ticket et redirige vers le choix du
  // moyen de paiement. Sert le cas « 2 téléphones, 1 numéro » quand les deux
  // achats partent du même appareil.
  async function rebuy() {
    if (!orderId || rebuyState === "loading") return;
    setRebuyState("loading");
    setRebuyError("");
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/rebuy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = (await res.json()) as { payUrl?: string; error?: string };
      if (!res.ok || !data.payUrl) throw new Error(data.error || "Rachat impossible. Réessayez.");
      window.location.assign(data.payUrl);
    } catch (e) {
      setRebuyState("error");
      setRebuyError(e instanceof Error ? e.message : "Rachat impossible. Réessayez.");
    }
  }

  // Copie du code au toucher. clipboard API (contexte https) avec repli
  // execCommand pour les mini-navigateurs captifs qui ne l'exposent pas.
  function copyCode() {
    if (!code) return;
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(done).catch(() => fallbackCopy(code) && done());
    } else if (fallbackCopy(code)) {
      done();
    }
  }
  function fallbackCopy(text: string): boolean {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, 99999);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  // Auto-connexion : le téléphone (encore sur le WiFi captif) navigue vers le
  // login du hotspot avec le code en identifiant + mot de passe (bouton
  // manuel ; le déclenchement automatique vit dans l'effet ci-dessous).
  function connectNow() {
    if (!loginUrl || !code) return;
    autoTriedRef.current = true; // plus de déclenchement auto après un clic
    setCountdown(null);
    window.location.assign(buildConnectUrl(loginUrl, code));
  }

  // Déclenchement AUTOMATIQUE dès l'affichage du code : compte à rebours de
  // 5 s (30 s avant : le client attendait). Le code reste lisible ensuite sur
  // la page d'état du hotspot (nom d'utilisateur) et part par SMS. Puis
  // navigation vers le
  // login du hotspot. Une seule fois (autoTriedRef) : si la connexion échoue et
  // que le client revient ici (retour navigateur / bfcache), on ne le repiège
  // pas en boucle — le bouton manuel reste.
  const autoTriedRef = useRef(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  useEffect(() => {
    if (phase !== "fulfilled" || !code || !loginUrl || autoTriedRef.current) return;

    setCountdown(AUTO_CONNECT_DELAY_S);
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(timer);
          // fin du décompte → tentative unique d'auto-connexion
          if (!autoTriedRef.current) {
            autoTriedRef.current = true;
            window.location.assign(buildConnectUrl(loginUrl, code));
          }
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, code, loginUrl]);

  // Le thème du point de vente est conservé dans l'URL pour les pages
  // suivantes ; cette page-ci porte la charte SafeLinkHub (même squelette que
  // /portal/pay).
  void theme;
  return (
    <main className={styles.shell} style={portalCssVars(SLATE_PORTAL_THEME) as React.CSSProperties}>
      <div className={styles.frame}>
        <div className={styles.statusRow}>
          <span className={styles.brand}>
            <span aria-hidden="true" className={styles.brandMark} /> SafeLinkHub
          </span>
          <span className={styles.statusPill}>
            {phase === "fulfilled" ? "Paiement reçu" : phase === "failed" ? "Paiement" : "Paiement en cours"}
          </span>
        </div>
      <div className={styles.card} style={{ textAlign: "center" }}>
        <Stepper current={phase === "fulfilled" ? 3 : 2} />
        {phase === "fulfilled" ? (
          <>
            <div style={{ marginBottom: 8 }}>
              <CheckCircle2 size={44} color={OK} style={{ display: "inline-block" }} />
            </div>
            <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0 0 6px" }}>
              Paiement reçu
            </h1>
            <p
              style={{
                color: INK_SOFT,
                fontSize: ".72rem",
                fontFamily: MONO,
                textTransform: "uppercase",
                letterSpacing: ".12em",
                margin: "0 0 6px",
              }}
            >
              Votre code WiFi
            </p>
            <button
              type="button"
              onClick={copyCode}
              title="Toucher pour copier"
              style={{
                display: "block",
                width: "100%",
                fontSize: "2rem",
                fontWeight: 700,
                fontFamily: MONO,
                letterSpacing: ".18em",
                color: INK,
                background: CLAY,
                border: `2px solid ${INK}`,
                padding: "10px 8px",
                margin: "0 0 4px",
                cursor: "pointer",
              }}
            >
              {code || "…"}
            </button>
            <p
              style={{
                color: copied ? OK : INK_SOFT,
                fontSize: ".78rem",
                fontFamily: MONO,
                margin: "0 0 12px",
              }}
            >
              {copied ? "Code copié !" : "Touchez le code pour le copier"}
            </p>

            {/* Le SMS est envoyé automatiquement ; ce bouton reste disponible
                pour renvoyer le code si le client ne l'a pas reçu. */}
            <div style={{ display: "flex", gap: 8, margin: "0 0 12px" }}>
              <button
                type="button"
                onClick={requestSms}
                disabled={smsState === "sending" || smsState === "sent"}
                style={{
                  flex: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "11px 8px",
                  border: `2px solid ${INK}`,
                  background: smsState === "sent" ? OK : "#FBFAF8",
                  color: smsState === "sent" ? "#FBFAF8" : INK,
                  fontSize: ".9rem",
                  fontWeight: 700,
                  cursor: smsState === "sending" || smsState === "sent" ? "default" : "pointer",
                }}
              >
                {smsState === "sent" ? (
                  <Check size={17} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <MessageSquareText size={17} strokeWidth={2.5} aria-hidden="true" />
                )}
                {smsState === "sending"
                  ? "Envoi…"
                  : smsState === "sent"
                    ? "Envoyé par SMS"
                    : "Recevoir par SMS"}
              </button>
              <button
                type="button"
                onClick={copyCode}
                style={{
                  flex: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "11px 8px",
                  border: `2px solid ${INK}`,
                  background: copied ? OK : "#FBFAF8",
                  color: copied ? "#FBFAF8" : INK,
                  fontSize: ".9rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {copied ? (
                  <Check size={17} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <Copy size={17} strokeWidth={2.5} aria-hidden="true" />
                )}
                {copied ? "Copié" : "Copier le code"}
              </button>
            </div>
            {smsState === "error" && (
              <p style={{ color: ERR, fontSize: ".78rem", margin: "0 0 12px" }}>
                {smsError || "Envoi SMS impossible. Copiez le code."}
              </p>
            )}

            {loginUrl && code ? (
              <>
                {countdown !== null && (
                  <p
                    style={{
                      color: INK_SOFT,
                      fontSize: ".82rem",
                      fontFamily: MONO,
                      margin: "0 0 8px",
                    }}
                  >
                    Connexion automatique dans {countdown} s…
                  </p>
                )}
                <button
                  type="button"
                  onClick={connectNow}
                  style={{
                    width: "100%",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    padding: "13px 16px",
                    margin: "0 0 12px",
                    border: `2px solid ${INK}`,
                    background: BRAND,
                    color: INK,
                    fontSize: "1rem",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  <Wifi size={19} strokeWidth={2.5} aria-hidden="true" />
                  {countdown !== null ? "Me connecter maintenant" : "Connecter mon téléphone"}
                </button>
                <p style={{ color: INK_SOFT, fontSize: ".82rem", margin: 0 }}>
                  Ça ne marche pas ? Retournez sur le portail WiFi (onglet <b>Code</b>) et
                  saisissez ce code.{" "}
                  {smsSent && <>Il vous a été envoyé par <b>SMS</b>.</>}
                </p>
              </>
            ) : (
              <p style={{ color: INK_SOFT, fontSize: ".92rem", margin: 0 }}>
                Retournez sur le portail WiFi (onglet <b>Code</b>) et saisissez ce code pour vous
                connecter.{" "}
                {smsSent && <>Il vous a été envoyé par <b>SMS</b>.</>}
              </p>
            )}

            {/* « 2 téléphones, 1 numéro » : racheter un ticket pour un autre
                appareil en un tap (même numéro, sans re-saisie ni OTP). */}
            <button
              type="button"
              onClick={rebuy}
              disabled={rebuyState === "loading"}
              style={{
                width: "100%",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                marginTop: 14,
                padding: "12px 16px",
                border: `2px solid ${INK}`,
                background: PAPER,
                color: INK,
                fontSize: ".95rem",
                fontWeight: 700,
                cursor: rebuyState === "loading" ? "default" : "pointer",
              }}
            >
              <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
              {rebuyState === "loading" ? "Redirection…" : "Acheter un autre ticket"}
            </button>
            <p style={{ color: INK_SOFT, fontSize: ".72rem", margin: "6px 0 0", lineHeight: 1.4 }}>
              Pour connecter un second téléphone avec le même numéro.
            </p>
            {rebuyState === "error" && (
              <p style={{ color: ERR, fontSize: ".78rem", margin: "8px 0 0" }}>
                {rebuyError || "Rachat impossible. Réessayez."}
              </p>
            )}
          </>
        ) : phase === "failed" ? (
          <>
            <div style={{ marginBottom: 8 }}>
              <AlertTriangle size={44} color={ERR} style={{ display: "inline-block" }} />
            </div>
            <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0 0 8px" }}>
              Paiement non abouti
            </h1>
            <p style={{ color: INK, fontSize: ".98rem", fontWeight: 700, margin: "0 0 14px" }}>
              {error || "Le paiement n’a pas pu être finalisé."}
            </p>
            <div style={{ textAlign: "left", margin: "0 0 16px", padding: "12px 14px", border: `1px solid ${INK}`, borderRadius: 12, background: PAPER }}>
              <p style={{ margin: "0 0 6px", fontSize: ".8rem", fontWeight: 800, letterSpacing: ".04em", textTransform: "uppercase" }}>
                Avant de réessayer
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: ".9rem", lineHeight: 1.55, color: INK_SOFT }}>
                <li>Votre solde couvre le forfait <b>et les frais</b> de l’opérateur.</li>
                <li>
                  Le numéro est bien celui du compte choisi (<b>01</b> Moov, <b>05</b> MTN, <b>07</b> Orange).
                </li>
                <li>Validez la demande dès qu’elle s’affiche sur le téléphone.</li>
              </ul>
            </div>
            {retryUrl ? (
              <a
                href={retryUrl}
                style={{ display: "block", padding: "14px 16px", border: `2px solid ${INK}`, borderRadius: 12, background: BRAND, color: INK, fontSize: "1rem", fontWeight: 800, textAlign: "center", textDecoration: "none", boxShadow: `4px 4px 0 ${INK}` }}
              >
                Réessayer ou choisir un autre moyen
              </a>
            ) : (
              <p style={{ color: INK_SOFT, fontSize: ".9rem", margin: 0 }}>
                Revenez à l’onglet Wi-Fi pour réessayer avec un autre moyen.
              </p>
            )}
            <RecoverLink slug={slug} />
          </>
        ) : (
          <>
            {lane && !inCaptive ? (
              <div style={{ margin: "0 0 18px" }}>
                {waveHref ? (
                  <a
                    href={waveHref}
                    style={{ display: "block", padding: "15px 16px", border: `2px solid ${INK}`, borderRadius: 12, background: BRAND, color: INK, fontSize: "1.05rem", fontWeight: 800, textAlign: "center", textDecoration: "none", boxShadow: `4px 4px 0 ${INK}` }}
                  >
                    Ouvrir l’app Wave
                  </a>
                ) : null}
                <p style={{ margin: "12px 0 0", fontSize: ".86rem", color: INK_SOFT, lineHeight: 1.5 }}>
                  Validez le paiement dans Wave, puis revenez ici : votre code s’affiche tout seul.
                </p>
              </div>
            ) : null}
            {lane && inCaptive ? (
              <div style={{ textAlign: "left", margin: "0 0 18px" }}>
                <p style={{ margin: "0 0 10px", fontSize: "1.05rem", fontWeight: 800, textAlign: "center" }}>
                  Finissez dans l’app Wave
                </p>
                {waveQr ? (
                  <a
                    href={waveQr}
                    style={{ display: "block", margin: "0 0 12px", padding: "15px 16px", border: `2px solid ${INK}`, borderRadius: 12, background: BRAND, color: INK, fontSize: "1.05rem", fontWeight: 800, textAlign: "center", textDecoration: "none", boxShadow: `4px 4px 0 ${INK}` }}
                  >
                    Ouvrir dans l’app Wave
                  </a>
                ) : null}
                <p style={{ margin: "0 0 8px", fontSize: ".84rem", color: INK_SOFT, textAlign: "center" }}>
                  Wave ne s’ouvre pas ? Faites ceci :
                </p>
                {laneSmsSent ? (
                  <ol style={{ margin: 0, paddingLeft: 22, fontSize: ".95rem", lineHeight: 1.6 }}>
                    <li>
                      Touchez <b>✓</b> en haut à droite de cette fenêtre.
                    </li>
                    <li>
                      Ouvrez le <b>SMS « payer »</b> reçu et touchez le lien : <b>Wave s’ouvre</b>.
                    </li>
                    <li>Validez : votre code Wi-Fi arrive par SMS.</li>
                  </ol>
                ) : (
                  <>
                    {payUrl ? (
                      <button
                        type="button"
                        onClick={copyPayUrl}
                        style={{ display: "block", width: "100%", padding: "12px 16px", border: `2px solid ${INK}`, borderRadius: 12, background: PAPER, color: INK, fontSize: ".98rem", fontWeight: 800, cursor: "pointer" }}
                      >
                        {linkCopied ? "Lien copié ✓" : "1. Copier le lien de paiement"}
                      </button>
                    ) : null}
                    <ol start={2} style={{ margin: "12px 0 0", paddingLeft: 22, fontSize: ".95rem", lineHeight: 1.6 }}>
                      <li>
                        Touchez <b>✓</b> en haut à droite de cette fenêtre.
                      </li>
                      <li>
                        Ouvrez <b>Safari</b>, collez le lien, touchez <b>Autoriser</b> : Wave s’ouvre.
                      </li>
                      <li>Validez : votre code Wi-Fi arrive par SMS.</li>
                    </ol>
                    {payUrl ? (
                      <input
                        readOnly
                        aria-label="Lien de paiement Wave"
                        value={payUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        style={{ width: "100%", boxSizing: "border-box", marginTop: 10, padding: "8px 10px", border: `1px solid ${INK}`, borderRadius: 8, fontSize: ".76rem", background: PAPER, color: INK_SOFT }}
                      />
                    ) : null}
                  </>
                )}
                <p style={{ margin: "10px 0 0", fontSize: ".76rem", color: INK_SOFT, textAlign: "center" }}>
                  Ce Wi-Fi laisse passer Wave pendant 15 minutes.
                </p>
              </div>
            ) : null}
            <style>{`@keyframes slh-spin{to{transform:rotate(360deg)}}`}</style>
            <div style={{ marginBottom: 12 }}>
              <Loader2
                size={44}
                color={BRAND}
                style={{ display: "inline-block", animation: "slh-spin 1s linear infinite" }}
              />
            </div>
            <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0 0 8px" }}>
              {slowWait
                ? "Le paiement prend un peu plus de temps"
                : lane
                  ? "En attente de votre paiement Wave…"
                  : "Confirmation du paiement…"}
            </h1>
            <p style={{ display: lane && !slowWait ? "none" : undefined, color: INK_SOFT, fontSize: ".95rem", margin: "0 0 4px", lineHeight: 1.5 }}>
              {slowWait ? (
                <>
                  Si vous venez de payer, patientez encore un instant. Si votre code ne s’affiche
                  pas, récupérez-le avec votre <b>numéro</b> — il vous a aussi été envoyé par{" "}
                  <b>SMS</b>.
                </>
              ) : (
                <>
                  Votre code WiFi s’affiche <b>ici même</b> dès la confirmation — quelques secondes.
                  Il vous est aussi envoyé par <b>SMS</b>. Pas besoin de recharger la page.
                </>
              )}
            </p>
            {slowWait && slug ? (
              <a
                href={`/portal/recover?slug=${encodeURIComponent(slug)}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "100%",
                  marginTop: 12,
                  padding: "13px 16px",
                  border: `2px solid ${INK}`,
                  background: BRAND,
                  color: INK,
                  fontSize: "1rem",
                  fontWeight: 800,
                  textDecoration: "none",
                }}
              >
                Retrouver mon code
              </a>
            ) : (
              <RecoverLink slug={slug} />
            )}
          </>
        )}
      </div>
      </div>
    </main>
  );
}

/** Lien de secours vers la récupération du code par numéro (paiement mobile
 * money terminé sur le téléphone sans retour du navigateur). Affiché sur les
 * états non aboutis de cette page — c'est là que le client stagne. */
function RecoverLink({ slug }: { slug: string }) {
  if (!slug) return null;
  return (
    <p style={{ margin: "16px 0 0", fontSize: ".82rem" }}>
      <a
        href={`/portal/recover?slug=${encodeURIComponent(slug)}`}
        style={{ color: INK, fontWeight: 700, textDecoration: "underline" }}
      >
        Déjà payé ? Retrouver mon code
      </a>
    </p>
  );
}
