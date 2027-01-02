"use client";

// Choix du moyen de paiement (page hébergée /portal/pay). Un clic crée la
// transaction GeniusPay du rail choisi (POST /api/portal/[slug]/pay) puis
// redirige la MÊME fenêtre vers le checkout du rail.
//
// La page LISTE chaque moyen (Wave, Orange, MTN, Moov, carte) comme le checkout
// GeniusPay : un clic initie le paiement sur CE rail précis (payment_method
// envoyé à /api/portal/[slug]/pay → GeniusPay renvoie l'URL du rail). Un lien
// « tous les moyens » ouvre en repli le checkout hébergé (payment_method omis)
// si un rail précis n'est pas activé côté marchand GeniusPay. Les domaines de
// redirection de chaque opérateur doivent être autorisés dans le walled-garden
// (Paramètres → Walled-garden) pour s'ouvrir derrière le portail.
//
// Mini-navigateur des portails captifs (CNA iOS / WebView Android) : il ne
// lance pas d'app et window.open y donne about:blank. Le serveur ouvre alors
// une « voie de paiement » (session hotspot restreinte, payment-lane.ts) et la
// page de suivi guide le client vers l'app Wave. Après paiement, un CODE WiFi
// s'affiche (+ SMS) : le client le saisit sur le portail pour se connecter.

import { useEffect, useRef, useState } from "react";
import type { PortalTheme } from "@/lib/portal/theme";
import { isCaptiveBrowser, waveAppHref, waveIntentHref, waveQrHref } from "@/lib/portal/browser-href";
import { OPERATOR_APPS, appLaunchHref, appPayHref, isAppPayPage, storeHref, ussdHref } from "@/lib/portal/operator-apps";
import styles from "../PortalExperience.module.css";

type Method = { id: string; label: string; logo: string };

// Action client renvoyée par GeniusPay v4 (miroir de V4NextAction, lib serveur
// non importable ici) : ouvrir l'app de l'opérateur / sa page, saisir un OTP
// (Orange *144*82#) ou valider la demande de code PIN reçue (push MTN/Moov).
type V4Action =
  | { kind: "app" | "redirect"; url: string }
  // resubmit : SasPay Orange — le code se transmet en RAPPELANT /pay (la
  // charge n'existe pas encore), pas via /pay-otp. dial : code USSD à composer.
  | { kind: "otp"; instructions: string; dial?: string; resubmit?: boolean }
  // url : page de l'agrégateur (PawaPay, PAL…) gardée en repli.
  | { kind: "push"; url?: string };

/** Push + page de l'agrégateur en repli (fallbackUrl de /pay). */
function withFallback(action: V4Action | null | undefined, fallbackUrl: string | null | undefined): V4Action | null {
  if (action?.kind === "push" && fallbackUrl && /^https:\/\//i.test(fallbackUrl)) return { kind: "push", url: fallbackUrl };
  return action ?? null;
}

type OpPrep = { orderId: string; checkoutUrl: string | null; action: V4Action | null };

// Liste des moyens affichés (logo + nom). Depuis le 2026-07-23, GeniusPay route
// TOUT rail forcé sauf Wave vers checkout.paystack.com (canal marchand cassé :
// « transaction pas valide / déjà effectuée ») — vérifié en créant une
// transaction test par rail. Le serveur (/api/portal/[slug]/pay) ne force donc
// plus que "wave" ; tout autre choix ouvre le checkout HÉBERGÉ GeniusPay
// (geniuspay.ci/checkout, payment_method omis — « Checkout Mode (Recommended) »
// de la doc), où le client retrouve son opérateur et où le routage est correct.
const METHODS: Method[] = [
  { id: "wave", label: "Wave", logo: "/payment/wave.png" },
  { id: "orange_money", label: "Orange Money", logo: "/payment/orange.png" },
  { id: "mtn_money", label: "MTN MoMo", logo: "/payment/mtn-momo.png" },
  { id: "moov_money", label: "Moov Money", logo: "/payment/moov.png" },
  // Djamo : GeniusPay v4 seulement (deep_link p.djamo.com → app Djamo).
  { id: "djamo", label: "Djamo", logo: "/payment/djamo.png" },
  // Carte Visa/Mastercard : routée (comme "hosted") vers le checkout hébergé
  // GeniusPay qui saisit la carte. Déjà atteignable via le lien « Carte bancaire
  // ou autre moyen » en bas — ici on la promeut en moyen à part entière.
  { id: "card", label: "Carte bancaire", logo: "/payment/visa.svg" },
];

// Opérateurs qui, comme Wave, lancent une APP (Orange Money/Max it, MTN MoMo,
// Moov Money) et souffrent donc du même piège en fenêtre captive iOS : il leur
// faut un VRAI lien touché vers leur checkout (sortie vers Chrome) + le vrai
// internet (voie de paiement, déjà ouverte par la préparation Wave au chargement).
const CAPTIVE_OPERATORS = ["orange_money", "mtn_money", "moov_money", "djamo"];

/**
 * Lien touché pour Wave : lien universel qr.pay.wave.com pour un checkout
 * GeniusPay (pay.wave.com), sinon le checkout tel quel (SasPay renvoie sa
 * propre URL, qui redirige vers l'app Wave — refusée jusqu'ici → « Wave —
 * réessayer » en zone SasPay). HTTPS seulement.
 * ponytail: pas de liste d'hôtes (celui de SasPay n'est pas documenté) ;
 * restreindre si le paramètre `wcu` sert de redirection abusive.
 */
/** iPhone / iPad (iPadOS se présente en Mac tactile). Lu au rendu d'un panneau
 *  ouvert par un tap, donc jamais au rendu serveur. */
function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/** Repli de l'intent d'app : même page (pas de rechargement), ancre #sans-app.
 *  `auto` : ouverture SANS tap. Chrome la bloque quand la passerelle a tardé
 *  (> ~5 s sans geste) et suit alors le repli — ce n'est PAS « app absente » :
 *  ancre neutre, sinon le bouton « Ouvrir l'app » disparaissait (08/12/2026). */
function noAppUrl(auto = false): string {
  return `${window.location.href.split("#")[0]}#${auto ? "ouvrir-app" : "sans-app"}`;
}

/** Sous-titre de chaque moyen : ce qui va se passer au tap. */
const METHOD_HINTS: Record<string, string> = {
  wave: "Ouvre l’app Wave",
  orange_money: "App Max it ou code #144*82#",
  mtn_money: "Validation sur votre téléphone",
  moov_money: "Validation sur votre téléphone",
  djamo: "Ouvre l’app Djamo",
  card: "Visa · Mastercard",
};

function checkoutHref(url: string): string | null {
  const wave = waveQrHref(url);
  if (wave) return wave;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export default function PayMethods({
  slug,
  orderId,
  theme,
  phone = "",
  operatorsV4 = false,
  prefetch = [],
  djamo = false,
  card = true,
  menuOpen: menuOpenAtLoad = false,
  mtnPage = false,
}: {
  slug: string;
  orderId: string;
  theme: PortalTheme;
  /** Numéro du client (SMS à soi-même du lien de paiement, fenêtre Wi-Fi Android). */
  phone?: string;
  /** Orange/MTN/Moov se préparent AU TAP (GeniusPay v4 ou SasPay) : préparer
   * d'avance initierait un vrai paiement (push) pour des opérateurs non choisis. */
  operatorsV4?: boolean;
  /** Moyens SANS demande au téléphone (liens) à préparer dès le chargement, un
   *  par un : prêts avant même l'ouverture du menu. Jamais MTN/Moov en push. */
  prefetch?: string[];
  /** Djamo proposé (clé GeniusPay v4 de l'org présente). */
  djamo?: boolean;
  /** Carte proposée (faux en zone SasPay sans Genius Pay : SasPay ne prend pas les cartes). */
  card?: boolean;
  /** Menu déjà ouvert au rendu serveur (rechargement de la voie Wave en cours de choix). */
  menuOpen?: boolean;
  /** MTN se paie sur une page web (Paystack) et non par une demande directe. */
  mtnPage?: boolean;
}) {
  const methods = METHODS.filter((m) => (m.id !== "djamo" || djamo) && (m.id !== "card" || card));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pageUrl, setPageUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [captive, setCaptive] = useState(false);
  // Fenêtre Wi-Fi ANDROID : elle ne lance JAMAIS d'app. Tout lien non-http
  // (wave://, intent://…) y affiche « Le réseau… nécessite l'ouverture d'une
  // autre application » et « Continuer quand même dans le navigateur » rouvre
  // le PORTAIL dans le navigateur PAR DÉFAUT — VidMate, Phoenix… sur bien des
  // Tecno/Infinix (vidéo du 07/12/2026). On guide donc vers Chrome nous-mêmes,
  // ou vers le lien reçu par SMS (lien d'app vérifié : Wave s'ouvre direct).
  const [androidCaptive, setAndroidCaptive] = useState(false);
  // Android (Chrome compris) : comme en fenêtre captive, Wave et les
  // opérateurs sont préparés puis rendus en VRAIS liens touchés — l'app s'ouvre
  // au 1er tap. L'ancien parcours (onglet about:blank puis navigation par
  // script) finissait sur la page web « Payez avec Wave → Finaliser le
  // paiement » : un tap de plus (vidéo du 07/12/2026, 20:34).
  const [android, setAndroid] = useState(false);
  const linkMode = captive || android;
  const [ios, setIos] = useState(false);
  const [handoff, setHandoff] = useState<{ method: string; label: string; link: string; checkoutUrl: string; orderId: string } | null>(null);

  // Wave préparé d'avance (fenêtre captive) : la tuile devient un VRAI lien
  // qr.pay.wave.com — voir /api/portal/[slug]/wave-prepare.
  const [wavePrep, setWavePrep] = useState<{ orderId: string; checkoutUrl: string; lane: boolean } | null>(null);
  const [waveLaunched, setWaveLaunched] = useState(false);
  // Menu = <details> natif : il s'ouvre au 1er tap MÊME avant le chargement du
  // JavaScript (~250 Ko, plusieurs secondes sur le Wi-Fi d'un hotspot). Un
  // <button> React ne répondait qu'après coup : « le menu tarde à s'ouvrir ».
  const [menuOpen, setMenuOpen] = useState(menuOpenAtLoad);
  const menuRef = useRef<HTMLDetailsElement>(null);
  // En fenêtre captive, la tuile Wave ATTEND la préparation (quelques
  // secondes) plutôt que de lancer l'ancien parcours en cas de tap précoce.
  // Elle ne repasse en bouton classique qu'en cas d'échec.
  const [wavePreparing, setWavePreparing] = useState(false);
  // Préparation Wave terminée (réussie ou non) : la suite peut démarrer sans
  // requête concurrente (le mini-navigateur iOS les avorte).
  const [waveSettled, setWaveSettled] = useState(false);
  const [prefetchDone, setPrefetchDone] = useState(0);
  const prefetchStarted = useRef(false);
  // Relance manuelle de la préparation Wave (bouton « réessayer » en captif) :
  // incrémenté, il re-déclenche l'effet ci-dessous jusqu'à obtenir le vrai lien.
  const [retryTick, setRetryTick] = useState(0);
  // Checkout PaiementPro pré-préparé par opérateur (captif) : rend la tuile en
  // VRAI lien touché vers Chrome. Pas de nouvelle voie par opérateur — celle de
  // Wave (ouverte au chargement) donne déjà du vrai internet à la MAC.
  const [opPreps, setOpPreps] = useState<Record<string, OpPrep>>({});
  const [opPreparing, setOpPreparing] = useState<string | null>(null);
  const [opLaunched, setOpLaunched] = useState<{ orderId: string; checkoutUrl: string } | null>(null);
  // v4 sans lien à ouvrir : saisie de l'OTP Orange ou attente du code PIN (push).
  const [panel, setPanel] = useState<{ orderId: string; method: string; action: V4Action } | null>(null);
  const [otp, setOtp] = useState("");
  const [dialCopied, setDialCopied] = useState(false);
  // App de l'opérateur absente (Chrome a suivi le repli #sans-app de l'intent) :
  // on met le code USSD en avant.
  const [noApp, setNoApp] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState("");

  useEffect(() => {
    // client-only : window absent au rendu serveur.
    const url = window.location.href;
    const ua = navigator.userAgent || "";
    const inCaptive = isCaptiveBrowser(ua);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPageUrl(url);
    if (menuRef.current?.open) setMenuOpen(true);
    setCaptive(inCaptive);
    const isAndroid = /Android/i.test(ua);
    setAndroid(isAndroid);
    setIos(isIosDevice());
    setAndroidCaptive(inCaptive && isAndroid);
    if (!inCaptive && !isAndroid) return;
    // Retour du rechargement ci-dessous : paiement Wave déjà préparé et voie
    // ouverte — la tuile est un lien tout de suite, sans nouvelle préparation.
    const sp = new URLSearchParams(window.location.search);
    const readyOrder = sp.get("wave");
    const readyCheckout = sp.get("wcu");
    if (readyOrder && readyCheckout && checkoutHref(readyCheckout)) {
      setWavePrep({ orderId: readyOrder, checkoutUrl: readyCheckout, lane: true });
      setWaveSettled(true);
      return;
    }
    let alive = true;
    let reloading = false;
    setWavePreparing(true);
    fetch(`/api/portal/${encodeURIComponent(slug)}/wave-prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, theme, captive: inCaptive }),
    })
      .then((r) => r.json())
      .then((d: { orderId?: string; checkoutUrl?: string; lane?: boolean }) => {
        if (alive && d.orderId && d.checkoutUrl && checkoutHref(d.checkoutUrl)) {
          if (d.lane === true) {
            // La fenêtre Wi-Fi iOS ne revérifie la connexion (✕ → ✓) qu'au
            // CHARGEMENT d'une page. Tant que ✓ n'est pas affiché, un tap sur
            // le lien Wave est chargé sur place (bloqué) au lieu de partir vers
            // Chrome puis l'app — l'« instabilité » de la vidéo 22:13. On
            // recharge donc la page une fois la voie ouverte : ✓ apparaît, et
            // la tuile n'est cliquable qu'après.
            const next = new URL(window.location.href);
            next.searchParams.set("wave", d.orderId);
            next.searchParams.set("wcu", d.checkoutUrl);
            if (menuRef.current?.open) next.searchParams.set("menu", "1");
            const target = next.toString();
            reloading = true;
            window.setTimeout(() => window.location.replace(target), 300);
            return;
          }
          setWavePrep({ orderId: d.orderId, checkoutUrl: d.checkoutUrl, lane: false });
        }
      })
      .catch(() => {
        /* repli : la tuile Wave garde le parcours classique */
      })
      .finally(() => {
        // Rechargement en cours (voie ouverte) : la tuile reste « Préparation… ».
        if (alive && !reloading) {
          setWavePreparing(false);
          setWaveSettled(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [slug, orderId, theme, retryTick]);

  // MTN / Moov : la demande de paiement (push) arrive ; on OUVRE l'app de
  // l'opérateur dans la foulée (Android hors fenêtre Wi-Fi : Chrome / onglet
  // capport). Une fois par commande.
  const pushAppLaunched = useRef<string | null>(null);
  // App déjà ouverte AU TAP (MoMo) : ne pas la relancer quand la demande arrive
  // (le client y valide peut-être déjà).
  const appOpenedAtTap = useRef<string | null>(null);
  // Orange via GeniusPay = page mpayment.orange-money.com, lien d'app de Max it
  // (iOS + Android) : Max it s'ouvre SUR le paiement. Panneau guidé (Chrome
  // Android, iPhone) : l'app d'abord, le code #144*82# seulement sans l'app.
  const orangeGuided = (method: string) => method === "orange_money" && !androidCaptive && (android || ios);
  // Dernier tap du client. Chrome n'ouvre une app par script que dans les ~5 s
  // qui suivent un tap : dans ce délai, un repli de l'intent veut dire « app
  // absente » (#sans-app → code USSD) ; au-delà, Chrome a pu la bloquer
  // (#ouvrir-app, neutre : le bouton « Ouvrir l'app » reste principal).
  const tapAt = useRef(0);
  const tapped = () => { tapAt.current = performance.now(); };
  const autoFallback = () => noAppUrl(performance.now() - tapAt.current > 4000);
  useEffect(() => {
    if (!panel) return;
    const app = OPERATOR_APPS[panel.method];
    if (!app || !android || androidCaptive || pushAppLaunched.current === panel.orderId) return;
    const a = panel.action;
    if (a.kind === "push" && appOpenedAtTap.current === panel.method) return;
    const href =
      a.kind === "push"
        ? appLaunchHref(app, autoFallback())
        : a.kind === "redirect" && isAppPayPage(panel.method, a.url)
          ? appPayHref(app, a.url, autoFallback())
          : null;
    if (!href) return;
    pushAppLaunched.current = panel.orderId;
    window.location.href = href;
  }, [panel, android, androidCaptive]);
  useEffect(() => {
    const onHash = () => { if (window.location.hash === "#sans-app") setNoApp(true); };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function paidUrlFor(id: string): URL {
    const u = new URL("/portal/paid", window.location.origin);
    u.searchParams.set("orderId", id);
    u.searchParams.set("slug", slug);
    u.searchParams.set("accent", theme.accent);
    u.searchParams.set("surface", theme.surface);
    u.searchParams.set("text", theme.text);
    return u;
  }

  // Au retour dans la fenêtre Wi-Fi (après Wave), on passe au suivi du
  // paiement : le code s'y affiche dès la confirmation.
  useEffect(() => {
    if (!waveLaunched || !wavePrep) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const u = paidUrlFor(wavePrep.orderId);
      u.searchParams.set("lane", "1");
      u.searchParams.set("pay", wavePrep.checkoutUrl);
      window.location.assign(u);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waveLaunched, wavePrep]);

  // Paiement par notification (MTN/Moov : PIN validé sur le téléphone) : la
  // page sondait seulement au tap « J'ai validé ». On sonde le statut en
  // fond et on bascule SEULS vers la page du code (affichage + auto-connexion)
  // dès que le paiement est confirmé — ou refusé, pour montrer l'erreur.
  // Orange (Max it ouvert sur le paiement) aussi : rien à saisir ici.
  const pushOrderId = panel?.action.kind === "push" || panel?.action.kind === "redirect" ? panel.orderId : null;
  useEffect(() => {
    if (!pushOrderId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/portal/${encodeURIComponent(slug)}/status?orderId=${encodeURIComponent(pushOrderId)}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as { status?: string };
        if (!alive) return;
        if (data.status === "fulfilled" || data.status === "failed") {
          window.location.assign(paidUrlFor(pushOrderId));
          return;
        }
      } catch {
        // Réseau capricieux : on réessaie au tour suivant.
      }
      if (alive) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // paidUrlFor ne dépend que de slug/theme, stables pendant le panneau.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushOrderId, slug]);

  // Tap sur la tuile Wave préparée : le lien part vers le navigateur puis
  // l'app Wave ; en parallèle on demande au routeur d'ouvrir la voie de
  // paiement (réseau pour l'app Wave). sendBeacon survit au départ de la page.
  function onWaveLinkTap() {
    if (!wavePrep) return;
    // Voie déjà ouverte au chargement : la rouvrir maintenant couperait la
    // session au moment précis où Chrome charge Wave.
    if (wavePrep.lane) {
      setWaveLaunched(true);
      return;
    }
    const payload = JSON.stringify({ orderId: wavePrep.orderId, checkoutUrl: wavePrep.checkoutUrl });
    const url = `/api/portal/${encodeURIComponent(slug)}/lane`;
    const sent = navigator.sendBeacon?.(url, new Blob([payload], { type: "application/json" }));
    if (!sent) {
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
    }
    setWaveLaunched(true);
  }

  // Pré-prépare le checkout d'un opérateur (Orange/MTN/Moov) pour en faire un
  // vrai lien touché. Pas de nouvelle voie (captive:false) : celle de Wave,
  // ouverte au chargement, couvre déjà la MAC. Une COPIE de commande par
  // opérateur préparé (expire en 3 h si non payée).
  async function prepareOperator(method: string, opts: { auto?: boolean } = {}) {
    if (!linkMode || opPreps[method] || opPreparing === method) return;
    if (!opts.auto) {
      tapped();
      setError("");
    }
    // MoMo et Moov Money : l'app s'ouvre DÈS le tap (Chrome Android), sans attendre la demande
    // de paiement — même si l'agrégateur (SasPay, Genius Pay…) la refuse
    // ensuite. Acceptée, la demande arrive dans l'app ouverte. App absente :
    // repli #sans-app (code USSD en principal).
    if (!opts.auto && (method === "mtn_money" || method === "moov_money") && android && !androidCaptive) {
      appOpenedAtTap.current = method;
      window.location.href = appLaunchHref(OPERATOR_APPS[method], noAppUrl());
    }
    setOpPreparing(method);
    try {
      const r = await fetch(`/api/portal/${encodeURIComponent(slug)}/wave-prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // android : Orange reste chez SasPay (code #144*82# composé via tel:,
        // seul moyen sans app depuis la fenêtre Wi-Fi Android).
        body: JSON.stringify({ orderId, method, theme, captive: false, android: androidCaptive }),
      });
      const d = (await r.json()) as {
        orderId?: string;
        checkoutUrl?: string | null;
        fallbackUrl?: string | null;
        action?: V4Action | null;
        error?: string;
      };
      if (r.ok && d.orderId && (d.checkoutUrl || d.action)) {
        const prep: OpPrep = { orderId: d.orderId, checkoutUrl: d.checkoutUrl ?? null, action: withFallback(d.action, d.fallbackUrl) };
        setOpPreps((prev) => ({ ...prev, [method]: prep }));
        // Lien d'app (Djamo) prêt après le tap : Chrome Android ouvre l'app SUR
        // le paiement tout de suite (paquet forcé), sans 2e tap. App absente :
        // sa page web. Orange a son panneau guidé (effet ci-dessus).
        const app = OPERATOR_APPS[method];
        if (!opts.auto && android && !androidCaptive && app && prep.checkoutUrl && isAppPayPage(method, prep.checkoutUrl) && !orangeGuided(method)) {
          setOpLaunched({ orderId: prep.orderId, checkoutUrl: prep.checkoutUrl });
          setMenuOpen(false);
          window.location.href = appPayHref(app, prep.checkoutUrl, prep.checkoutUrl);
          return;
        }
        // OTP / push : rien à toucher — la consigne s'affiche tout de suite.
        if (!prep.checkoutUrl && prep.action && !opts.auto) {
          setPanel({ orderId: prep.orderId, method, action: prep.action });
          setMenuOpen(false);
        } else if (orangeGuided(method) && prep.checkoutUrl && !opts.auto) {
          setPanel({ orderId: prep.orderId, method, action: { kind: "redirect", url: prep.checkoutUrl } });
          setMenuOpen(false);
        }
      } else if (!opts.auto) {
        // Refus (ex. SasPay) : le motif s'affiche ; la tuile propose « réessayer ».
        setError(d.error || "Paiement impossible. Réessayez.");
      }
    } catch {
      if (!opts.auto) setError("Erreur réseau. Réessayez.");
    } finally {
      setOpPreparing((cur) => (cur === method ? null : cur));
    }
  }

  // À l'ouverture du menu en captif, on prépare les opérateurs EN SÉQUENCE (pas
  // 3 fetch simultanés) : le mini-navigateur captif iOS (CNA) avorte les requêtes
  // concurrentes — le serveur aboutit (la commande est créée) mais la réponse ne
  // revient pas au client, et la tuile reste coincée sur « réessayer ». Une seule
  // requête à la fois (comme Wave, qui marche) : les tuiles deviennent des liens
  // l'une après l'autre (~1 s chacune).
  //
  // JAMAIS en GeniusPay v4 : préparer = INITIER un vrai paiement, qui envoie une
  // demande de code PIN (push MTN/Moov) au téléphone du client pour des
  // opérateurs qu'il n'a pas choisis. En v4, l'opérateur se prépare au tap.
  //
  // Dès le CHARGEMENT (plus à l'ouverture du menu), juste après Wave : quand le
  // client touche « Choisir un moyen », les liens sont déjà prêts.
  useEffect(() => {
    if (!linkMode || !waveSettled || !prefetch.length || prefetchStarted.current) return;
    prefetchStarted.current = true;
    // Différé hors du rendu synchrone (prepareOperator pose un état tout de suite).
    window.setTimeout(async () => {
      for (const m of prefetch) {
        await prepareOperator(m, { auto: true });
        setPrefetchDone((n) => n + 1);
      }
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkMode, waveSettled]);

  // Retour dans la fenêtre Wi-Fi après l'app opérateur : on sonde le statut de la
  // COPIE payée (le code s'affiche dès la confirmation), comme pour Wave.
  useEffect(() => {
    if (!opLaunched) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const u = paidUrlFor(opLaunched.orderId);
      u.searchParams.set("lane", "1");
      u.searchParams.set("pay", opLaunched.checkoutUrl);
      window.location.assign(u);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opLaunched]);

  // Orange (v4 awaiting_otp, ou SasPay avant création) : transmet le code généré par *144*82#, puis
  // passe au suivi — le code Wi-Fi s'y affiche dès la confirmation.
  async function submitOtp() {
    if (!panel || otpBusy) return;
    setOtpBusy(true);
    setOtpError("");
    try {
      const resubmit = panel.action.kind === "otp" && panel.action.resubmit;
      const r = resubmit
        ? await fetch(`/api/portal/${encodeURIComponent(slug)}/pay`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: panel.orderId, method: panel.method, theme, otp, captive: false, android: androidCaptive }),
          })
        : await fetch(`/api/portal/${encodeURIComponent(slug)}/pay-otp`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: panel.orderId, otp }),
          });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error || "Code refusé. Réessayez.");
      window.location.assign(paidUrlFor(panel.orderId));
    } catch (e) {
      setOtpError(e instanceof Error ? e.message : "Erreur réseau. Réessayez.");
      setOtpBusy(false);
    }
  }

  async function pay(method: string) {
    if (busy) return;
    setBusy(method);
    setError("");
    tapped();
    // Navigateur normal : on ouvre une fenêtre VIDE TOUT DE SUITE, dans le geste
    // du tap (sinon iOS la bloque), on la navigue vers le checkout une fois créé,
    // et l'onglet d'origine va sonder /portal/paid.
    //
    // JAMAIS dans le mini-navigateur captif (CNA iOS) : là, window.open
    // n'ouvre PAS Safari — il remplace la vue par about:blank, décharge notre
    // page et le POST /pay n'aboutit pas (RUE-NICOLAS 12/10/2026 : page blanche,
    // commandes restées `pending`). Même fenêtre → checkout ; le webhook
    // GeniusPay + le rattrapage serveur honorent la commande et le code part par
    // SMS, sans page de sondage.
    const win = captive || orangeGuided(method) ? null : window.open("", "_blank");
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Voie routeur seulement pour Wave : c'est la seule qui lance une app
        // ayant besoin du réseau. Orange/MTN/Moov valident par une demande
        // sur le téléphone (page web + notification), sans app.
        body: JSON.stringify({ orderId, method, theme, captive: captive && method === "wave" }),
      });
      // Réponse non-JSON (page d'erreur d'un proxy) : message lisible au lieu
      // de l'erreur brute de Safari « The string did not match… ».
      const data = (await res.json().catch(() => ({
        error: "Le service de paiement ne répond pas. Réessayez dans un instant.",
      }))) as {
        checkoutUrl?: string | null;
        fallbackUrl?: string | null;
        action?: V4Action | null;
        error?: string;
        lane?: boolean;
        smsSent?: boolean;
      };
      if (!res.ok || (!data.checkoutUrl && !data.action)) {
        throw new Error(data.error || "Paiement impossible. Réessayez.");
      }
      // GeniusPay v4 sans lien (OTP Orange / push PIN MTN-Moov) : la fenêtre
      // vide ne sert à rien, on affiche la consigne sur cette page.
      if (!data.checkoutUrl && data.action) {
        if (win && !win.closed) win.close();
        setBusy(null);
        setPanel({ orderId, method, action: withFallback(data.action, data.fallbackUrl) ?? data.action });
        return;
      }
      if (!data.checkoutUrl) throw new Error("Paiement impossible. Réessayez.");
      // Orange (Safari iPhone) : panneau guidé, Max it s'ouvre au tap.
      if (orangeGuided(method)) {
        setBusy(null);
        setPanel({ orderId, method, action: { kind: "redirect", url: data.checkoutUrl } });
        return;
      }
      const paidUrl = new URL("/portal/paid", window.location.origin);
      paidUrl.searchParams.set("orderId", orderId);
      paidUrl.searchParams.set("slug", slug);
      paidUrl.searchParams.set("accent", theme.accent);
      paidUrl.searchParams.set("surface", theme.surface);
      paidUrl.searchParams.set("text", theme.text);
      // Voie de paiement ouverte par le routeur : l'app Wave a du réseau et la
      // fenêtre captive va proposer « Terminé ». On reste sur NOTRE page de
      // suivi (consignes + sondage du statut) au lieu de charger le checkout
      // dans un mini-navigateur qui ne sait pas lancer d'app.
      if (data.lane) {
        paidUrl.searchParams.set("lane", "1");
        if (data.smsSent) paidUrl.searchParams.set("sms", "1");
        paidUrl.searchParams.set("pay", data.checkoutUrl);
        window.location.assign(paidUrl);
        return;
      }
      if (win && !win.closed) {
        // Wave : le lien qr.pay.wave.com (lien universel) ouvre l'app directement.
        win.location.href = waveQrHref(data.checkoutUrl) ?? data.checkoutUrl;
        // GeniusPay v3 ne redirige PAS vers success_url après paiement (le client
        // reste bloqué sur geniuspay.ci). On envoie donc l'onglet D'ORIGINE (sur
        // notre domaine, derrière le walled-garden) sonder le statut : c'est CE
        // sondage qui déclenche la fulfillment, lance l'auto-login et AFFICHE le
        // code — indépendamment du retour de geniuspay.ci.
        window.location.assign(paidUrl);
      } else {
        window.location.assign(waveQrHref(data.checkoutUrl) ?? data.checkoutUrl); // fenêtre bloquée → même fenêtre
      }
    } catch (e) {
      if (win && !win.closed) win.close();
      setBusy(null);
      setError(e instanceof Error ? e.message : "Erreur réseau. Réessayez.");
    }
  }

  // MTN par Paystack : UN toucher ouvre la page de paiement. Navigateur normal :
  // dans un nouvel onglet, pendant que celui-ci suit le paiement (/portal/paid
  // affiche le code et connecte l'appareil, même si Paystack ne ramène pas le
  // client). Fenêtre Wi-Fi : même fenêtre (window.open y casse la page).
  // Commande COPIÉE : l'originale reste payable autrement.
  async function payOnPage(method: string) {
    setBusy(method);
    setError("");
    tapped();
    const win = captive ? null : window.open("", "_blank");
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wave-prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, method, theme, captive: false, android: androidCaptive }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        orderId?: string;
        checkoutUrl?: string | null;
        action?: V4Action | null;
        error?: string;
      };
      const url = d.checkoutUrl ? checkoutHref(d.checkoutUrl) : null;
      if (!res.ok || !d.orderId || (!url && !d.action)) throw new Error(d.error || "Paiement impossible. Réessayez.");
      if (!url) {
        // Paystack indisponible : la demande est partie sur le téléphone.
        win?.close();
        setBusy(null);
        setMenuOpen(false);
        setPanel({ orderId: d.orderId, method, action: d.action! });
      } else if (win && !win.closed) {
        win.location.href = url;
        window.location.assign(paidUrlFor(d.orderId));
      } else {
        setBusy(null); // retour arrière : le menu doit resservir
        window.location.assign(url);
      }
    } catch (e) {
      win?.close();
      setBusy(null);
      setError(e instanceof Error ? e.message : "Erreur réseau. Réessayez.");
    }
  }

  async function copyLink() {
    const url = pageUrl || window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard indisponible : le champ reste sélectionnable à la main */
    }
  }

  const linkRow = (
    <div className={styles.linkRow}>
      <input
        readOnly
        aria-label="Lien de cette page"
        className={styles.linkInput}
        value={pageUrl}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button type="button" className={styles.copyButton} onClick={copyLink}>
        {copied ? "Copié" : "Copier"}
      </button>
    </div>
  );

  // Champ de sélection (demande opérateur, 13/10/2026) : « Choisir un moyen de
  // paiement ▾ » déplie les opérateurs, UN tap sur une ligne lance le
  // paiement — pas de bouton « Payer » en plus. Volontairement PAS un
  // <select> natif : dans la fenêtre Wi-Fi iOS, seul un vrai lien TOUCHÉ
  // (ligne Wave = lien qr.pay.wave.com) part vers Chrome puis l'app Wave ;
  // un changement de <select> suivi d'une navigation reste dans la fenêtre.
  const chosen = METHODS.find((m) => m.id === busy) ?? (waveLaunched ? METHODS[0] : null);
  const triggerLabel = handoff
    ? `${handoff.label} — voir ci-dessous`
    : waveLaunched
    ? "Wave ouvert…"
    : chosen
      ? `${chosen.label} — ouverture…`
      : "Choisir un moyen de paiement";

  // Préparation en fond (Wave puis liens opérateurs) : barre de progression en
  // tête du menu tant que tout n'est pas prêt.
  const prefetchTotal = linkMode ? prefetch.length : 0;
  const prepTotal = (linkMode ? 1 : 0) + prefetchTotal;
  const prepDone = (linkMode && waveSettled ? 1 : 0) + Math.min(prefetchDone, prefetchTotal);
  const preparingAll = linkMode && prepDone < prepTotal;

  const optionContent = (
    m: Method,
    label: string,
    { badge = false, state = "ready" }: { badge?: boolean; state?: "ready" | "wait" | "retry" } = {},
  ) => (
    <>
      <span className={styles.selectLogo}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={m.logo} alt="" />
      </span>
      <span className={styles.selectLabel}>
        <span className={styles.selectTitle}>{label}</span>
        <span className={styles.selectHint}>
          {state === "wait" ? "Préparation sécurisée…" : state === "retry" ? "Touchez pour réessayer" : METHOD_HINTS[m.id] ?? ""}
        </span>
      </span>
      {badge && state === "ready" ? <span className={styles.selectBadge}>Le plus rapide</span> : null}
      {state === "wait" ? (
        <span aria-hidden="true" className={styles.paySpinner} />
      ) : (
        <span aria-hidden="true" className={styles.selectGo}>›</span>
      )}
    </>
  );

  return (
    <div>
      <p className={styles.payHeading} id="slh-pay-label">
        Moyen de paiement
      </p>
      <details
        ref={menuRef}
        className={styles.selectBox}
        open={menuOpen}
        onToggle={(e) => setMenuOpen(e.currentTarget.open)}
      >
        <summary
          className={styles.selectTrigger}
          aria-haspopup="listbox"
          aria-labelledby="slh-pay-label"
          aria-disabled={busy ? true : undefined}
          onClick={(e) => { if (busy) e.preventDefault(); }}
        >
          {chosen ? (
            <span className={styles.selectLogo}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={chosen.logo} alt="" />
            </span>
          ) : null}
          <span className={styles.selectLabel}>{triggerLabel}</span>
          {busy ? (
            <span aria-hidden="true" className={styles.paySpinner} />
          ) : (
            <span aria-hidden="true" className={`${styles.selectChevron} ${menuOpen ? styles.selectChevronOpen : ""}`}>
              ▾
            </span>
          )}
        </summary>
        {!busy && !panel ? (
          <ul className={styles.selectMenu} role="listbox" aria-labelledby="slh-pay-label" aria-busy={preparingAll}>
            {preparingAll ? (
              <li role="presentation" className={styles.selectStatus} aria-live="polite">
                <span>
                  Préparation des paiements… <b>{prepDone}/{prepTotal}</b>
                </span>
                <span className={styles.selectProgress}>
                  <span style={{ width: `${Math.max(12, (prepDone / prepTotal) * 100)}%` }} />
                </span>
              </li>
            ) : null}
            {methods.map((m) => {
              const waveLink = m.id === "wave" && wavePrep ? checkoutHref(wavePrep.checkoutUrl) : null;
              if (waveLink) {
                // Vrai lien universel touché : iOS propose « Ouvrir dans Chrome »,
                // puis qr.pay.wave.com ouvre l'app Wave.
                return (
                  <li key={m.id} role="option" aria-selected={false}>
                    <a
                      // Fenêtre Wi-Fi Android : intent:// y échoue et finit sur la
                      // page « Finaliser le paiement » de Wave ; son lien wave://
                      // ouvre l'app directement (Redmi Android 15, 08/12/2026).
                      href={android ? ((androidCaptive ? waveAppHref(wavePrep!.checkoutUrl) : waveIntentHref(wavePrep!.checkoutUrl)) ?? waveLink) : waveLink}
                      className={styles.selectOption}
                      onClick={() => {
                        onWaveLinkTap();
                        setMenuOpen(false);
                        // Android : l'intent ouvre l'app Wave de force ; si la
                        // fenêtre Wi-Fi la refuse, le guide reste au retour.
                        if (androidCaptive && wavePrep) {
                          setHandoff({ method: "wave", label: "Wave", link: waveLink, checkoutUrl: wavePrep.checkoutUrl, orderId: wavePrep.orderId });
                        }
                      }}
                    >
                      {optionContent(m, m.label, { badge: true })}
                    </a>
                  </li>
                );
              }
              // En fenêtre captive (CNA iOS), le parcours CLASSIQUE de Wave
              // dead-end : window.location.assign charge pay.wave.com SUR PLACE et
              // l'app ne s'ouvre jamais (bloqué sur « Ouverture de l'application
              // Wave… »). On n'offre donc JAMAIS le bouton classique pour Wave en
              // captif — seulement « préparation… » (auto) ou « réessayer » (relance
              // wave-prepare) jusqu'à obtenir le vrai lien qr.pay.wave.com touché.
              if (m.id === "wave" && linkMode) {
                return (
                  <li key={m.id} role="option" aria-selected={false} aria-disabled={wavePreparing}>
                    <button
                      type="button"
                      disabled={wavePreparing}
                      className={`${styles.selectOption} ${styles.selectOptionWait}`}
                      onClick={() => { if (!wavePreparing) setRetryTick((n) => n + 1); }}
                    >
                      {optionContent(m, "Wave", { badge: true, state: wavePreparing || !waveSettled ? "wait" : "retry" })}
                    </button>
                  </li>
                );
              }
              // Orange/MTN/Moov en captif : MÊME piège que Wave (leur app ne
              // s'ouvre pas depuis le CNA). On n'offre donc pas le bouton classique
              // (navigation sur place) : vrai lien touché vers le checkout quand
              // prêt (→ « Ouvrir dans Chrome » → app opérateur), sinon
              // « préparation… / réessayer ».
              if (CAPTIVE_OPERATORS.includes(m.id) && linkMode) {
                const op = opPreps[m.id];
                if (op?.checkoutUrl && orangeGuided(m.id) && isAppPayPage(m.id, op.checkoutUrl)) {
                  const url = op.checkoutUrl;
                  // Lien d'app Max it touché : l'app s'ouvre SUR le paiement en un
                  // tap (Android : intent, repli #sans-app ; iPhone : lien
                  // universel). Le panneau prend le relais au retour (suivi).
                  return (
                    <li key={m.id} role="option" aria-selected={false}>
                      <a
                        href={android ? appPayHref(OPERATOR_APPS.orange_money, url, noAppUrl()) : url}
                        className={styles.selectOption}
                        onClick={() => {
                          pushAppLaunched.current = op.orderId;
                          setPanel({ orderId: op.orderId, method: m.id, action: { kind: "redirect", url } });
                          setMenuOpen(false);
                        }}
                      >
                        {optionContent(m, m.label)}
                      </a>
                    </li>
                  );
                }
                if (op?.checkoutUrl && orangeGuided(m.id)) {
                  const url = op.checkoutUrl;
                  return (
                    <li key={m.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        className={styles.selectOption}
                        onClick={() => { tapped(); setPanel({ orderId: op.orderId, method: m.id, action: { kind: "redirect", url } }); setMenuOpen(false); }}
                      >
                        {optionContent(m, m.label)}
                      </button>
                    </li>
                  );
                }
                if (op?.checkoutUrl) {
                  const link = op.checkoutUrl;
                  const app = OPERATOR_APPS[m.id];
                  // v4 deep_link : 2e tap = vrai geste (comme le lien Wave) → l'app
                  // de l'opérateur s'ouvre ; la page de suivi prend le relais au retour.
                  // Lien d'app vérifié (Djamo) : Chrome Android FORCE l'app (paquet),
                  // app absente → sa page web ; iPhone : lien universel tel quel.
                  return (
                    <li key={m.id} role="option" aria-selected={false}>
                      <a
                        href={android && !androidCaptive && app && isAppPayPage(m.id, link) ? appPayHref(app, link, link) : link}
                        className={styles.selectOption}
                        onClick={() => {
                          setOpLaunched({ orderId: op.orderId, checkoutUrl: link });
                          setMenuOpen(false);
                          if (androidCaptive && /^https:/i.test(link)) {
                            setHandoff({ method: m.id, label: m.label, link, checkoutUrl: link, orderId: op.orderId });
                          }
                        }}
                      >
                        {optionContent(m, op.action?.kind === "app" ? `Ouvrir l’app ${m.label}` : m.label)}
                      </a>
                    </li>
                  );
                }
                if (op?.action) {
                  const action = op.action;
                  return (
                    <li key={m.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        className={styles.selectOption}
                        onClick={() => { tapped(); setPanel({ orderId: op.orderId, method: m.id, action }); setMenuOpen(false); }}
                      >
                        {optionContent(m, m.label)}
                      </button>
                    </li>
                  );
                }
                // En attente : en cours, ou encore dans la file de préparation.
                const queued = linkMode && prefetch.includes(m.id) && prefetch.indexOf(m.id) >= prefetchDone;
                const preparing = opPreparing === m.id || queued;
                return (
                  <li key={m.id} role="option" aria-selected={false} aria-disabled={preparing}>
                    <button
                      type="button"
                      disabled={preparing}
                      className={`${styles.selectOption} ${preparing ? styles.selectOptionWait : ""}`}
                      onClick={() => {
                        if (preparing) return;
                        void (m.id === "mtn_money" && mtnPage ? payOnPage(m.id) : prepareOperator(m.id));
                      }}
                    >
                      {optionContent(m, m.label, {
                        state: preparing ? "wait" : operatorsV4 || !prefetch.includes(m.id) ? "ready" : "retry",
                      })}
                    </button>
                  </li>
                );
              }
              return (
                <li key={m.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className={styles.selectOption}
                    onClick={() => {
                      setMenuOpen(false);
                      void (m.id === "mtn_money" && mtnPage ? payOnPage(m.id) : pay(m.id));
                    }}
                  >
                    {optionContent(m, m.label, { badge: m.id === "wave" })}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </details>

      {panel ? (
        <div className={styles.notice} role="status" style={{ marginTop: 12 }}>
          {panel.action.kind === "redirect" && panel.method === "orange_money" ? (() => {
            const url = panel.action.url;
            const orange = OPERATOR_APPS.orange_money;
            // Max it s'ouvre SUR le paiement : Android = intent (app absente →
            // repli #sans-app), iPhone = lien universel (sans l'app : page Orange).
            const payPage = isAppPayPage("orange_money", url);
            const appHref = android
              ? payPage ? appPayHref(orange, url, noAppUrl()) : appLaunchHref(orange, noAppUrl())
              : payPage ? url : null;
            const appFirst = Boolean(appHref) && !noApp;
            return (
              <>
                {/* Peu de mots, des pictos : clients souvent peu lettrés. */}
                {appFirst ? (
                  <ol className={styles.paySteps}>
                    <li><span aria-hidden="true">📲</span> <b>{orange.app}</b> s’ouvre sur le paiement</li>
                    <li><span aria-hidden="true">🔢</span> Tapez votre <b>code secret Orange Money</b></li>
                    <li><span aria-hidden="true">✅</span> Revenez ici : votre code Wi-Fi s’affiche</li>
                  </ol>
                ) : (
                  <ol className={styles.paySteps}>
                    <li><span aria-hidden="true">📞</span> Composez <b>#144*82#</b>, choisissez <b>2</b> : un code arrive par SMS</li>
                    <li><span aria-hidden="true">👉</span> Touchez <b>« Payer avec Orange Money »</b></li>
                    <li><span aria-hidden="true">🔢</span> Tapez votre <b>numéro</b> et le <b>code</b>, puis Confirmer</li>
                  </ol>
                )}
                {appHref ? (
                  <a
                    className={appFirst ? styles.primaryButton : styles.secondaryButton}
                    href={appHref}
                    onClick={ios ? () => setOpLaunched({ orderId: panel.orderId, checkoutUrl: url }) : undefined}
                    style={{ display: "block", textAlign: "center", marginBottom: 8 }}
                  >
                    Ouvrir {orange.app}
                  </a>
                ) : null}
                {appFirst ? (
                  <button type="button" className={styles.textLink} style={{ marginBottom: 10 }} onClick={() => setNoApp(true)}>
                    Pas d’application ? Payer avec le code #144*82#
                  </button>
                ) : (
                  <>
                    {ios ? (
                      // iOS ignore les liens tel: avec * ou # : on copie le code.
                      <>
                        <button
                          type="button"
                          className={styles.primaryButton}
                          style={{ display: "block", width: "100%", textAlign: "center", marginBottom: 6 }}
                          onClick={() => {
                            void navigator.clipboard?.writeText("#144*82#").then(() => setDialCopied(true)).catch(() => {});
                          }}
                        >
                          {dialCopied ? "Copié ✓" : "📞 Copier #144*82#"}
                        </button>
                        <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                          Ouvrez l’app <b>Téléphone</b> 📞, collez <b>#144*82#</b>, appelez et choisissez <b>2</b>.
                        </p>
                      </>
                    ) : (
                      <a
                        className={styles.primaryButton}
                        href={ussdHref("#144*82#")}
                        style={{ display: "block", textAlign: "center", marginBottom: 8 }}
                      >
                        📞 Composer #144*82#
                      </a>
                    )}
                    <a
                      className={styles.primaryButton}
                      href={url}
                      onClick={() => setOpLaunched({ orderId: panel.orderId, checkoutUrl: url })}
                      style={{ display: "block", textAlign: "center", marginBottom: 8 }}
                    >
                      Payer avec Orange Money
                    </a>
                  </>
                )}
                <button
                  type="button"
                  className={styles.secondaryButton}
                  style={{ width: "100%" }}
                  onClick={() => window.location.assign(paidUrlFor(panel.orderId))}
                >
                  J’ai validé — afficher mon code Wi-Fi
                </button>
              </>
            );
          })() : panel.action.kind === "otp" ? (
            <>
              {panel.method === "orange_money" ? (
                <ol className={styles.paySteps}>
                  <li><span aria-hidden="true">📞</span> Composez <b>{panel.action.dial ?? "#144*82#"}</b> et appelez</li>
                  <li><span aria-hidden="true">2️⃣</span> Choisissez <b>2</b></li>
                  <li><span aria-hidden="true">💬</span> Tapez ici le <b>code reçu par SMS</b></li>
                </ol>
              ) : (
                <p style={{ margin: "0 0 10px", lineHeight: 1.5 }}>{panel.action.instructions}</p>
              )}
              {panel.method === "orange_money" ? (
                isIosDevice() ? (
                  // iOS IGNORE tout lien tel: contenant * ou # (règle Apple anti
                  // détournement d'appel) : le bouton « Composer » ne faisait
                  // rien sur iPhone. On copie le code, le client le colle dans
                  // l'app Téléphone.
                  <>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      style={{ display: "block", width: "100%", textAlign: "center", marginBottom: 6 }}
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(panel.action.kind === "otp" ? panel.action.dial ?? "#144*82#" : "#144*82#")
                          .then(() => setDialCopied(true))
                          .catch(() => {});
                      }}
                    >
                      {dialCopied ? "Copié ✓" : `Copier ${panel.action.dial ?? "#144*82#"}`}
                    </button>
                    <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                      Ouvrez l’app <b>Téléphone</b> 📞, collez le code et appelez.
                    </p>
                  </>
                ) : (
                  // Android : tel: ouvre le composeur avec le code USSD (# encodé en %23).
                  <a
                    className={styles.primaryButton}
                    href={`tel:${(panel.action.dial ?? "#144*82#").replace(/#/g, "%23")}`}
                    style={{ display: "block", textAlign: "center", marginBottom: 10 }}
                  >
                    📞 Composer {panel.action.dial ?? "#144*82#"}
                  </a>
                )
              ) : null}
              <label className={styles.fieldLabel} htmlFor="slh-pay-otp">
                Code reçu
              </label>
              <input
                id="slh-pay-otp"
                className={styles.input}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
              />
              <button
                type="button"
                className={styles.primaryButton}
                style={{ marginTop: 10, width: "100%" }}
                disabled={otpBusy || otp.length < 4}
                onClick={() => void submitOtp()}
              >
                {otpBusy ? "Validation…" : "Valider le paiement"}
              </button>
              {otpError ? (
                <p className={styles.error} role="alert" style={{ marginTop: 8 }}>
                  {otpError}
                </p>
              ) : null}
            </>
          ) : (
            <>
              {(() => {
                const label = METHODS.find((x) => x.id === panel.method)?.label ?? "";
                const app = OPERATOR_APPS[panel.method];
                // L'app ne s'ouvre que dans Chrome Android (pas la fenêtre Wi-Fi).
                // Le bouton reste TOUJOURS là : « app absente » (#sans-app) ne fait
                // que passer le code USSD en principal.
                const canOpenApp = Boolean(app) && android && !androidCaptive;
                const appFirst = canOpenApp && !noApp;
                // L'app s'ouvre : le code USSD n'est qu'un secours, replié.
                const foldUssd = appFirst || (ios && !captive);
                const ussdHelp = app?.ussd ? (
                  // Sans app (ou sans internet) : le menu USSD de l'opérateur.
                    ios ? (
                      // iOS ignore les liens tel: avec * ou # : on copie le code.
                      <>
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          style={{ display: "block", width: "100%", textAlign: "center", marginBottom: 6 }}
                          onClick={() => {
                            void navigator.clipboard?.writeText(app.ussd ?? "").then(() => setDialCopied(true)).catch(() => {});
                          }}
                        >
                          {dialCopied ? "Copié ✓" : `📞 Pas de message ? Copier ${app.ussd}`}
                        </button>
                        {captive && wavePrep?.lane ? (
                          // Fenêtre Wi-Fi iPhone avec ✓ (voie de paiement = en ligne) :
                          // la fermer par ✓ GARDE le Wi-Fi ; quitter autrement le coupe.
                          // Le serveur connecte ensuite l'appareil par sa MAC dès le
                          // paiement confirmé (fulfill), sans revenir sur cette page.
                          <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                            Touchez d’abord <b>✓</b> en haut à droite : le Wi-Fi reste connecté. Ouvrez
                            l’app <b>Téléphone</b> 📞, collez <b>{app.ussd}</b>, appelez et validez le paiement
                            en attente : vous êtes <b>connecté automatiquement</b>.
                          </p>
                        ) : (
                          <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                            Ouvrez l’app <b>Téléphone</b> 📞, collez <b>{app.ussd}</b>, appelez et validez le paiement en attente.
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <a
                          className={appFirst ? styles.secondaryButton : styles.primaryButton}
                          href={ussdHref(app.ussd)}
                          style={{ display: "block", textAlign: "center", marginBottom: 6 }}
                        >
                          📞 {canOpenApp ? "Pas d’application ? " : ""}Composer {app.ussd}
                        </a>
                        <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                          Appelez, puis validez le paiement en attente avec votre code secret.
                        </p>
                      </>
                    )
                ) : null;
                return (
                  <>
                    {/* Peu de mots, des pictos : clients souvent peu lettrés. */}
                    <ol className={styles.paySteps}>
                      <li><span aria-hidden="true">📲</span> Un message s’affiche sur votre téléphone</li>
                      <li><span aria-hidden="true">🔢</span> Tapez votre <b>code secret {label}</b></li>
                      <li><span aria-hidden="true">✅</span> Revenez ici : votre code Wi-Fi s’affiche</li>
                    </ol>
                    {canOpenApp && app ? (
                      // Vrai tap : l'ouverture auto est bloquée par Chrome quand la
                      // passerelle tarde (> ~5 s). App absente → repli #sans-app.
                      <a
                        className={appFirst ? styles.primaryButton : styles.secondaryButton}
                        href={appLaunchHref(app, noAppUrl())}
                        style={{ display: "block", textAlign: "center", marginBottom: 8 }}
                      >
                        Ouvrir {app.app}
                      </a>
                    ) : ios && !captive && app ? (
                      // iPhone : ni MTN ni Moov ne déclarent de lien d'app. Leur fiche
                      // App Store porte « Ouvrir » quand l'app est installée.
                      <>
                        <a
                          className={styles.primaryButton}
                          href={storeHref(app, true)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: "block", textAlign: "center", marginBottom: 6 }}
                        >
                          Ouvrir {app.app}
                        </a>
                        <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                          Puis touchez <b>Ouvrir</b> sur la page qui s’affiche.
                        </p>
                      </>
                    ) : null}
                    {ussdHelp && foldUssd ? (
                      <details className={styles.fallbackDetails} style={{ margin: "4px 0 12px" }}>
                        <summary style={{ marginBottom: 8 }}>Pas l’application ? Payer avec {app?.ussd}</summary>
                        {ussdHelp}
                      </details>
                    ) : ussdHelp}
                    <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>
                      Rien ne s’affiche ? Vérifiez que le numéro est bien celui de votre compte {label}.
                      {panel.action.kind === "push" && panel.action.url ? (
                        <>
                          {" "}
                          <a href={panel.action.url}>Ouvrir la page de paiement</a>
                        </>
                      ) : null}
                      {app ? (
                        <>
                          {" "}
                          <a href={storeHref(app, ios)} target="_blank" rel="noopener noreferrer">
                            Télécharger {app.app}
                          </a>
                        </>
                      ) : null}
                    </p>
                  </>
                );
              })()}
              <button
                type="button"
                className={OPERATOR_APPS[panel.method] ? styles.secondaryButton : styles.primaryButton}
                style={{ width: "100%" }}
                onClick={() => window.location.assign(paidUrlFor(panel.orderId))}
              >
                J’ai validé — afficher mon code Wi-Fi
              </button>
            </>
          )}
          {/* Seules les COPIES (captif) laissent l'original payable autrement. */}
          {panel.orderId !== orderId ? (
            <button
              type="button"
              className={styles.textLink}
              style={{ marginTop: 10 }}
              onClick={() => { setPanel(null); setOtp(""); setOtpError(""); setDialCopied(false); }}
            >
              Choisir un autre moyen
            </button>
          ) : null}
        </div>
      ) : null}


      {handoff ? (
        // Fenêtre Wi-Fi Android : aucune app ne s'y ouvre (code AOSP). Deux
        // sorties : « Continuer dans le navigateur » (→ /portal/resume, qui
        // relance l'app), ou le lien envoyé par SMS à soi-même — touché dans
        // Messages, Android l'ouvre dans l'app (liens d'app vérifiés), quel
        // que soit le navigateur par défaut (VidMate, Phoenix…).
        <div className={styles.notice} role="status" style={{ marginTop: 12 }}>
          <p style={{ margin: "0 0 10px", lineHeight: 1.5 }}>
            Android interdit à la fenêtre Wi-Fi d’ouvrir l’app <b>{handoff.label}</b>. Sur le message
            d’Android, touchez <b>« Continuer dans le navigateur »</b> : {handoff.label} s’ouvre ensuite.
          </p>
          <a
            className={styles.primaryButton}
            href={handoff.method === "wave" ? waveIntentHref(handoff.checkoutUrl) ?? handoff.link : handoff.link}
            style={{ display: "block", textAlign: "center", marginBottom: 10 }}
          >
            Ouvrir {handoff.label}
          </a>
          {phone ? (
            <>
              <a
                className={styles.secondaryButton}
                href={`sms:+${phone.replace(/\D/g, "")}?body=${encodeURIComponent(handoff.link)}`}
                style={{ display: "block", textAlign: "center" }}
              >
                Ça ne marche pas ? M’envoyer le lien par SMS
              </a>
              <p className={styles.muted} style={{ margin: "8px 0 0", fontSize: ".8rem", lineHeight: 1.5 }}>
                Envoyez le SMS à votre numéro puis touchez le lien : l’app <b>{handoff.label}</b> s’ouvre
                directement. Votre <b>code Wi-Fi</b> s’affiche ici après le paiement.
              </p>
            </>
          ) : null}
        </div>
      ) : null}

      {busy && !waveLaunched ? (
        <div className={styles.payLoading} role="status" aria-live="polite">
          <span aria-hidden="true" className={styles.paySpinner} />
          <span>Ouverture du paiement sécurisé… un instant.</span>
        </div>
      ) : null}

      {waveLaunched ? (
        <p className={styles.hint} style={{ margin: "12px 0 0" }}>
          Validez le paiement dans <b>Wave</b>, puis revenez ici : votre <b>code Wi-Fi</b> s’affiche
          tout seul.
        </p>
      ) : null}

      <p className={`${styles.muted}`} style={{ margin: "12px 0 0", fontSize: ".84rem", textAlign: "center", lineHeight: 1.5 }}>
        {captive ? (
          <>
            L’app de votre opérateur s’ouvre (ou une demande de validation arrive sur votre
            téléphone). Votre <b>code Wi-Fi</b> s’affiche ensuite ici et par SMS.
          </>
        ) : (
          <>
            Validez dans l’app ou sur votre téléphone : votre <b>code Wi-Fi</b> s’affiche
            ensuite ici et par SMS.
          </>
        )}
      </p>

      {error ? (
        <p className={styles.error} role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      ) : null}

      <div className={styles.secondaryLinks}>
        <button type="button" className={styles.textLink} disabled={Boolean(busy)} onClick={() => pay("hosted")}>
          {busy === "hosted" ? "Ouverture…" : "Carte bancaire ou autre moyen"}
        </button>
        <a className={styles.textLink} href={`/portal/recover?slug=${encodeURIComponent(slug)}`}>
          Déjà payé ? Retrouver mon code
        </a>
      </div>

      {/* Aide : où télécharger chaque app, ou le code USSD à composer sans app. */}
      <details className={styles.fallbackDetails}>
        <summary>Pas l’app ? Téléchargez-la ou payez par code</summary>
        <ul style={{ margin: "8px 0", paddingLeft: 18, lineHeight: 1.7 }}>
          {methods.map((m) => {
            const app = OPERATOR_APPS[m.id];
            if (!app) return null;
            return (
              <li key={m.id}>
                <b>{m.label}</b> :{" "}
                <a href={storeHref(app, ios)} target="_blank" rel="noopener noreferrer">
                  {app.app} sur {ios ? "l’App Store" : "Google Play"}
                </a>
                {app.ussd ? (
                  <>
                    {" "}· sans app :{" "}
                    {android ? <a href={ussdHref(app.ussd)}><b>{app.ussd}</b></a> : <b>{app.ussd}</b>}
                  </>
                ) : null}
                {m.id === "orange_money" ? <> (code de paiement : <b>#144*82#</b>)</> : null}
              </li>
            );
          })}
        </ul>
      </details>

      {/* Repli rare : rouvrir cette page dans Chrome/Safari. Replié par défaut. */}
      <details className={styles.fallbackDetails}>
        <summary>La page ne réagit pas ?</summary>
        <p className={styles.muted} style={{ margin: "8px 0", fontSize: ".82rem", lineHeight: 1.5 }}>
          Copiez ce lien et ouvrez-le dans <b>Chrome</b> ou <b>Safari</b>.
        </p>
        {linkRow}
      </details>

      <p className={`${styles.secureNote} ${styles.muted}`}>Paiement sécurisé via GeniusPay.</p>
    </div>
  );
}
