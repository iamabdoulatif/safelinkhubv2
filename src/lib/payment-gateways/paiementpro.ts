// PaiementPro via GeniusPay (payment_method="paiementpro") : la page de
// paiement hébergée chez PaiementPro fait d'abord choisir PAYS puis OPÉRATEUR.
// Le client l'a DÉJÀ choisi sur notre page : on présélectionne le canal côté
// serveur (même appel que leur page : setTranChannel.php) et on envoie le
// client directement sur l'étape de paiement de l'opérateur. Vérifié le
// 13/10/2026 : Orange CI → page officielle Orange Money (#144*82# / Max it),
// MTN CI / Moov CI → formulaire PaiementPro de l'opérateur.

const BASE = "https://www.paiementpro.net/webservice/onlinepayment";

/** Canal PaiementPro par (méthode du portail, pays). Côte d'Ivoire seulement
 * pour l'instant : ailleurs, le client choisit sur la page PaiementPro. */
const CHANNELS: Record<string, Record<string, string>> = {
  CI: { orange_money: "OMCIV2", mtn_money: "MOMOCI", moov_money: "FLOOZ" },
};

export function paiementProChannel(method: string, iso2: string | undefined): string | null {
  return (iso2 && CHANNELS[iso2]?.[method]) || null;
}

/**
 * Le raccourci `processing_v2.php` saute le chooser et va DIRECT à l'étape de
 * traitement. Il ne marche que pour les opérateurs dont l'étape est une
 * REDIRECTION externe (Orange Money → page officielle #144*82#/Max it). Pour
 * MTN (MOMOCI) et Moov (FLOOZ), cette étape est un formulaire rendu DANS la page
 * PaiementPro : dans le webview captif il arrivait blanc/bloqué. Ces opérateurs
 * restent donc sur la page standard PaiementPro (opérateur déjà présélectionné
 * par setTranChannel), qui s'affiche correctement.
 */
export function usesProcessingShortcut(method: string): boolean {
  return method === "orange_money";
}

/** sessionid d'une URL de paiement PaiementPro, ou null. */
export function paiementProSession(paymentUrl: string): string | null {
  try {
    const u = new URL(paymentUrl);
    if (!/(^|\.)paiementpro\.net$/i.test(u.hostname)) return null;
    return u.searchParams.get("sessionid");
  } catch {
    return null;
  }
}

/**
 * Présélectionne l'opérateur et renvoie l'URL de l'étape de paiement ; en cas
 * d'échec (canal inconnu, réponse ≠ "0", réseau), renvoie l'URL d'origine —
 * le client choisira lui-même sur la page PaiementPro.
 */
export async function preselectPaiementPro(
  paymentUrl: string,
  method: string,
  iso2: string | undefined,
): Promise<string> {
  const session = paiementProSession(paymentUrl);
  const channel = paiementProChannel(method, iso2);
  if (!session || !channel) return paymentUrl;
  try {
    const res = await fetch(`${BASE}/v2/setTranChannel.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: `sessionid=${encodeURIComponent(session)}&channel=${encodeURIComponent(channel)}`,
      signal: AbortSignal.timeout(6000),
    });
    const code = (await res.text()).trim();
    if (code !== "0") return paymentUrl;
    // Opérateur présélectionné côté serveur. Orange : raccourci direct (redirige
    // vers la page officielle). MTN/Moov : page standard PaiementPro, sinon le
    // formulaire de processing arrive blanc dans le webview captif.
    if (!usesProcessingShortcut(method)) return paymentUrl;
    // Orange : processing_v2.php redirige (302) vers la page officielle Orange
    // Money (#144*82# / Max it). On suit la redirection CÔTÉ SERVEUR pour que le
    // lien touché ouvre Orange DIRECTEMENT, sans l'écran PaiementPro intermédiaire.
    return resolveOrangeDestination(`${BASE}/processing_v2.php?sessionid=${encodeURIComponent(session)}`);
  } catch {
    return paymentUrl;
  }
}

/**
 * Suit la redirection de processing_v2.php (Orange) côté serveur et renvoie
 * l'URL FINALE hors paiementpro.net (page officielle Orange Money → Max it),
 * pour que le lien touché ouvre Orange directement. Au moindre échec on garde
 * l'URL processing : le navigateur suivra lui-même la redirection.
 */
export async function resolveOrangeDestination(
  processingUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  let url = processingUrl;
  try {
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
      });
      if (res.status < 300 || res.status >= 400) break;
      const loc = res.headers.get("location");
      if (!loc) break;
      url = new URL(loc, url).toString();
      if (!/(^|\.)paiementpro\.net$/i.test(new URL(url).hostname)) return url;
    }
  } catch {
    /* garde processingUrl */
  }
  return processingUrl;
}

// ── MTN / Moov : la demande part de NOTRE serveur ───────────────────────────
// Leur étape est un formulaire (numéro + « Valider ») chargé en jQuery depuis
// des CDN : blanc dans la fenêtre Wi-Fi. Le client a déjà donné son numéro : on
// envoie nous-mêmes la demande que fait ce formulaire. Il valide avec son code
// secret, le portail ouvre son app. Réponses relevées le 02/01/2027 : « code|message|uuid ».

export type PaiementProPush =
  | { ok: true; reference: string; session: string; uuid: string; phone: string }
  /** maybeSent : sans réponse claire, une demande est peut-être déjà sur le
   *  téléphone → ne pas relancer ailleurs (deux débits). */
  // badNumber : l'opérateur ne connaît pas ce numéro → aucun autre prestataire n'y peut rien.
  | { ok: false; error: string; maybeSent: boolean; badNumber?: boolean };

async function postForm(path: string, form: Record<string, string>, fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(`${BASE}/v2/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(25_000),
  });
  return (await res.text()).trim();
}

/** Réponse brute de PaiementPro au journal (numéros masqués) : seul moyen de
 *  savoir après coup si l'opérateur a vraiment pris la demande. */
function logReply(step: "push" | "check", reference: string, method: string, text: string) {
  const reply = text.replace(/\d{8,}/g, "#").slice(0, 200);
  console.log(JSON.stringify({ level: "info", msg: `paiementpro ${step}`, reference, method, reply }));
}

/** Envoie la demande de paiement MTN ou Moov (CI) au téléphone du client. */
export async function pushPaiementPro(
  input: { paymentUrl: string; method: "mtn_money" | "moov_money"; reference: string; amountFcfa: number; phone: string },
  fetchImpl: typeof fetch = fetch,
): Promise<PaiementProPush> {
  const session = paiementProSession(input.paymentUrl);
  const channel = paiementProChannel(input.method, "CI");
  if (!session || !channel) return { ok: false, error: "Page PaiementPro introuvable.", maybeSent: false };
  const phone = input.phone.replace(/[^0-9]/g, "");
  const amount = String(input.amountFcfa);
  try {
    const set = await postForm("setTranChannel.php", { sessionid: session, channel }, fetchImpl);
    if (set !== "0") return { ok: false, error: "Opérateur refusé par PaiementPro.", maybeSent: false };
  } catch {
    return { ok: false, error: "PaiementPro injoignable.", maybeSent: false };
  }
  let text: string;
  try {
    text =
      input.method === "mtn_money"
        ? await postForm("init_mtnci-payment_v2.php", { Amount: amount, Reference: input.reference, MSISDN: phone, id: session }, fetchImpl)
        : await postForm(
            "init_moov-payment_v2.php",
            { from: "online", bill_reference_no: input.reference, amount, destMsisdn: phone, merchantRefid: session },
            fetchImpl,
          );
  } catch {
    logReply("push", input.reference, input.method, "(pas de réponse)");
    return { ok: false, error: "PaiementPro n'a pas répondu.", maybeSent: true };
  }
  logReply("push", input.reference, input.method, text);
  const [code, , uuid = ""] = text.split("|").map((v) => v.trim());
  if (code === (input.method === "mtn_money" ? "1000" : "0")) {
    return { ok: true, reference: input.reference, session, uuid, phone };
  }
  // Codes d'erreur vus : « -1 ». Toute autre forme (page d'erreur…) est ambiguë.
  const refused = /^-?\d+$/.test(code);
  if (refused && /MSISDN/i.test(text)) {
    const name = input.method === "mtn_money" ? "MTN MoMo" : "Moov Money";
    return { ok: false, error: `Votre numéro n'est pas un compte ${name}. Choisissez un autre moyen de paiement.`, maybeSent: false, badNumber: true };
  }
  return { ok: false, error: "L'opérateur a refusé la demande de paiement.", maybeSent: !refused };
}

/**
 * Leur page interroge PaiementPro jusqu'à la validation, puis revient chez
 * GeniusPay : personne ne l'a ouverte ici, donc on le fait à sa place. Renvoie
 * true si l'opérateur a confirmé. L'argent n'est JAMAIS tenu pour reçu sur cette
 * seule réponse : le ticket attend la confirmation de GeniusPay (/status).
 * ponytail: suivi en mémoire, perdu si le serveur redémarre dans les 5 min ; à
 * mettre en base si des paiements validés restent en attente.
 */
export async function watchPaiementPro(
  push: Extract<PaiementProPush, { ok: true }>,
  input: { method: "mtn_money" | "moov_money"; amountFcfa: number },
  opts: { fetchImpl?: typeof fetch; everyMs?: number; tries?: number } = {},
): Promise<boolean> {
  const { fetchImpl = fetch, everyMs = 6000, tries = 50 } = opts;
  let last = "";
  for (let i = 0; i < tries; i++) {
    await new Promise((r) => setTimeout(r, everyMs));
    try {
      const text =
        input.method === "mtn_money"
          ? await postForm("checkapproved_mtnci_v2.php", { Reference: push.reference, id: push.session, uuid: push.uuid }, fetchImpl)
          : await postForm(
              "check_moov-payment_v2.php",
              { destMsisdn: push.phone, amount: String(input.amountFcfa), bill_reference_no: push.reference, merchantRefid: push.session },
              fetchImpl,
            );
      if (text !== last) logReply("check", push.reference, input.method, text);
      last = text;
      const code = text.split("|")[0].trim();
      if (code === (input.method === "mtn_money" ? "-1" : "47") || code === "") continue;
      if (code !== "0") return false;
      const back = await postForm("getReturnUrl_v2.php", { id: push.session, responsecode: "0" }, fetchImpl);
      const url = URL.canParse(back) ? new URL(back) : null;
      if (url?.protocol === "https:" && /(^|\.)(geniuspay|genius)\.ci$/i.test(url.hostname)) {
        await fetchImpl(url.toString(), { redirect: "manual", signal: AbortSignal.timeout(15_000) });
      }
      return true;
    } catch {
      /* réseau : on réessaie au tour suivant */
    }
  }
  return false;
}
