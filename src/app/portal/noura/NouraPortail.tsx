"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUp, BadgeCheck, Camera, CircleHelp, Image as ImageIcon, KeyRound, Loader2, LockKeyhole, MessageCircleQuestion, Mic, ShieldCheck, Square, Volume2, VolumeX, WifiOff } from "lucide-react";
import { NOURA } from "@/components/support/support-chat-ui";
import { choisirMainsLibres, deverrouiller, sonPermis, useMainsLibres } from "@/components/support/noura-ecran";
import { useLecture, useMicro } from "@/components/support/use-voix";
import { reduirePhoto } from "@/components/support/photo";
import s from "./noura.module.css";
import { codeDuQr, type PhotoLue } from "@/lib/portal/photo-ticket";
import { lireDemande, phraseTicketPerdu, type Demande, type ReponseTicketPerdu } from "@/lib/portal/ticket-perdu";

type Message = { role: "user" | "assistant"; content: string; code?: string; motDePasse?: string; loginUrl?: string | null; bloque?: boolean; demande?: boolean; sms?: boolean; proteger?: boolean; local?: boolean };

const ACCUEIL = "Bonjour, je suis Noura, votre assistante Wi-Fi. Dites-moi ce qui vous arrive : ticket perdu, oublié, déconnecté ou bloqué ?";
/** Le client se tait : deux relances, puis elle attend. */
const RELANCES = [
  "Je suis toujours là. Avez-vous perdu votre ticket, ou est-ce qu'il est bloqué ?",
  "Prenez votre temps. Touchez un bouton, ou touchez le micro quand vous voulez me parler.",
];
const RELANCE_CODE = "Je vous attends. Recopiez le code du ticket, lettre par lettre, puis touchez le bouton.";
const SANS_MICRO =
  "Cette fenêtre Wi-Fi ne donne pas accès au micro. Touchez le micro de votre clavier pour dicter, ou restez sur ce Wi-Fi et ouvrez le portail dans Chrome ou Safari.";
const SANS_PHOTO =
  "Cette fenêtre Wi-Fi n'ouvre pas l'appareil photo. Tapez le code du ticket, ou restez sur ce Wi-Fi et ouvrez le portail dans Chrome.";
const PHOTO_LUE = "J'ai lu votre ticket. Comparez chaque lettre du code avec le papier, corrigez si besoin (0 et O, 1 et l se ressemblent), puis touchez le bouton.";
const GUIDE: Record<Demande, string> = {
  perdu: "D'accord, cherchons votre ticket. Touchez d'abord « Chercher avec ce téléphone » : ça marche pour tous les tickets.",
  oublie: "Pas de souci. Je cherche avec votre téléphone, sans le code.",
  deconnecte: "D'accord. Je regarde pourquoi votre ticket s'est déconnecté.",
  bloque: "D'accord. Tapez le code du ticket, et je regarde ce qui le bloque.",
  valable: "D'accord. Tapez le code du ticket, et je vous dis s'il est valable.",
  proteger: "Bonne idée. Donnez votre numéro et choisissez un code secret de quatre chiffres. Vous retrouverez ce ticket même avec un autre téléphone.",
  responsable: "D'accord. Écrivez quel ticket vous aviez et quand vous l'avez acheté. Le responsable vous répond ici même.",
};
const HORS_LIGNE = "Je n'arrive pas à joindre le serveur. Restez connecté à ce Wi-Fi et réessayez.";

/** Le MAC arrive après « # », posé par la bulle du portail. */
const lireMac = () => new URLSearchParams(window.location.hash.slice(1)).get("mac") ?? "";
/** Les derniers codes saisis sur ce téléphone, par le même chemin. */
const lireCodes = () => (new URLSearchParams(window.location.hash.slice(1)).get("codes") ?? "").split(",").filter(Boolean);

/** QR lu par le téléphone lui-même, quand il sait le faire : exact, et la photo ne part nulle part. */
async function qrDuTicket(photo: Blob): Promise<string> {
  type Lecteur = new (o: { formats: string[] }) => { detect(image: ImageBitmap): Promise<{ rawValue: string }[]> };
  const Detecteur = (window as unknown as { BarcodeDetector?: Lecteur }).BarcodeDetector;
  if (!Detecteur) return "";
  try {
    const trouves = await new Detecteur({ formats: ["qr_code"] }).detect(await createImageBitmap(photo));
    const codes = [...new Set(trouves.map((t) => codeDuQr(t.rawValue)).filter(Boolean))];
    return codes.length === 1 ? codes[0] : "";
  } catch {
    return "";
  }
}

function lienConnexion(loginUrl: string, code: string, motDePasse = code) {
  const url = new URL(loginUrl);
  url.searchParams.set("username", code);
  url.searchParams.set("password", motDePasse);
  return url.toString();
}

export default function NouraPortail({
  slug,
  routerId,
  zone,
  portail,
  conversation,
  indicatif,
  pays,
}: {
  slug: string;
  routerId: string;
  zone: string;
  portail: string | null;
  conversation: boolean;
  indicatif: string;
  pays: { d: string; f: string; n: string }[];
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [demande, setDemande] = useState<Demande | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [question, setQuestion] = useState("");
  /** Demande envoyée au responsable, en attente de sa réponse. */
  const [attente, setAttente] = useState<string | null>(null);
  /** Code refusé juste avant : il part avec la demande. */
  const [codeRefuse, setCodeRefuse] = useState("");
  /** Ticket que Noura vient de rendre : proposé à la protection. */
  const [aProteger, setAProteger] = useState("");
  /** Code lu sur une photo : écrit dans la case, le client le relit. */
  const [codeLu, setCodeLu] = useState("");
  const appareil = useRef<HTMLInputElement>(null);
  /** Code secret oublié : le numéro qui attend son code par SMS. */
  const [parSms, setParSms] = useState<{ phone: string; dialCode: string } | null>(null);
  const [attenteSms, setAttenteSms] = useState(false);
  const bas = useRef<HTMLDivElement>(null);
  const fil = useRef<HTMLDivElement>(null);
  const dire = (m: Message) => setMessages((l) => [...l, m]);
  const base = `/api/portal/${encodeURIComponent(slug)}`;
  /** La conversation est parlée : elle répond à voix haute, puis écoute. */
  const vocal = useRef(false);
  const adresse = (quoi: "voix" | "parole") => `${base}/noura/${quoi}?routerId=${encodeURIComponent(routerId)}`;
  const { cle, lire, taire } = useLecture("fr", adresse);
  const mainsLibres = useMainsLibres();
  /** Son refusé avant un premier geste : on invite à toucher l'écran. */
  const [attendGeste, setAttendGeste] = useState(false);
  /** Micro refusé ou en panne : elle parle encore, mais ne le redemande plus seule. */
  const microCoupe = useRef(false);
  const manuel = useRef(false);
  const relances = useRef(0);
  useEffect(() => {
    // Un formulaire s'ouvre souvent sous l'écran : on l'amène, sinon rien ne semble se passer.
    const carte = demande && fil.current?.querySelector("form");
    if (carte) carte.scrollIntoView({ block: "start" });
    else if (messages.length) bas.current?.scrollIntoView({ block: "end" });
  }, [messages, occupe, demande]);

  const ecouter = useRef(() => {});
  const direPuisEcouter = async (texte: string) => {
    if (vocal.current && (await lire(texte, 0))) ecouter.current();
  };
  const repondre = (m: Omit<Message, "role">) => {
    dire({ role: "assistant", ...m });
    void direPuisEcouter(m.content);
  };

  const envoyer = (chemin: string, corps: unknown) =>
    fetch(base + chemin, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });

  async function traiter(titre: string, action: () => Promise<Omit<Message, "role">>) {
    relances.current = 0;
    setDemande(null);
    setAttenteSms(false);
    dire({ role: "user", content: titre, local: true });
    setOccupe(true);
    try {
      repondre({ local: true, ...(await action()) });
    } catch {
      dire({ role: "assistant", content: HORS_LIGNE, local: true });
    } finally {
      setOccupe(false);
    }
  }

  function ticketPerdu(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const secret = String(f.get("secret") ?? "").trim();
    if (secret) {
      const numero = { phone: String(f.get("phone") ?? ""), dialCode: String(f.get("dial") ?? "") };
      setParSms(numero);
      return void ticketProtege("Retrouver mon ticket protégé", { ...numero, secret });
    }
    void traiter("J'ai perdu mon ticket", async () => {
      const r = (await (await envoyer("/recover-code", { phone: f.get("phone"), dialCode: f.get("dial"), mac: lireMac() })).json()) as ReponseTicketPerdu;
      if (r.code) return { content: "Je reconnais ce téléphone, c'est bien lui qui a acheté. Voici votre code :", code: r.code, loginUrl: r.loginUrl };
      return { content: r.error && r.found === undefined ? r.error : phraseTicketPerdu(r).texte };
    });
  }

  /** Protéger (avec `code`), retrouver, ou recevoir un code par SMS : même route. */
  const ticketProtege = (titre: string, corps: Record<string, unknown>) =>
    traiter(titre, async () => {
      const r = (await (await envoyer("/noura/proteger", { routerId, mac: lireMac(), ...corps })).json()) as { ok?: boolean; texte?: string; code?: string; motDePasse?: string; sms?: boolean; attenteSms?: boolean; demande?: boolean; error?: string };
      setAttenteSms(!!r.attenteSms);
      return { content: r.texte ?? r.error ?? HORS_LIGNE, sms: r.sms, demande: r.demande, ...(r.ok && r.code && { code: r.code, motDePasse: r.motDePasse, loginUrl: portail }) };
    });

  function proteger(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void ticketProtege("Protéger mon ticket", { code: f.get("code"), phone: f.get("phone"), dialCode: f.get("dial"), secret: f.get("secret") });
  }

  const memeTelephone = (titre = "Retrouver mon ticket avec ce téléphone", deconnecte = false) =>
    traiter(titre, async () => {
      const r = (await (await envoyer("/noura/telephone", { routerId, mac: lireMac(), codes: lireCodes(), deconnecte })).json()) as { texte?: string; code?: string; motDePasse?: string; bloque?: boolean; demande?: boolean; error?: string };
      // Rien par l'appareil : reste le numéro de l'achat.
      if (!r.code) setDemande("perdu");
      return { content: r.texte ?? r.error ?? HORS_LIGNE, code: r.code, motDePasse: r.motDePasse, bloque: r.bloque, demande: r.demande, proteger: !!r.code && !r.bloque, loginUrl: portail };
    });

  function verifierCode(e: FormEvent<HTMLFormElement>, verifier: boolean) {
    e.preventDefault();
    void traiterCode(String(new FormData(e.currentTarget).get("code") ?? "").trim(), verifier);
  }

  function traiterCode(code: string, verifier: boolean) {
    return traiter(verifier ? "Mon ticket est-il valable ?" : "Mon ticket est bloqué", async () => {
      const r = (await (await envoyer("/noura/ticket", { code, verifier, routerId, mac: lireMac() })).json()) as { texte?: string; ok?: boolean; code?: string; demande?: boolean; error?: string };
      setCodeRefuse(r.demande ? code : "");
      // Le code tel que la borne le connaît : le clavier met des majuscules en trop.
      return { content: r.texte ?? r.error ?? HORS_LIGNE, demande: r.demande, proteger: r.ok, ...(r.ok && { code: r.code ?? code, loginUrl: portail }) };
    });
  }

  /** Android récent n'ouvre que la galerie sans « capture », et que l'appareil photo avec. */
  function photographier(galerie = false) {
    finir(false);
    taire();
    // Il cadre son ticket : ni relance, ni micro pendant ce temps.
    relances.current = RELANCES.length;
    if (galerie) appareil.current?.removeAttribute("capture");
    else appareil.current?.setAttribute("capture", "environment");
    appareil.current?.click();
    // La fenêtre Wi-Fi d'Android ignore le choix d'un fichier, sans rien dire.
    if (/Android/.test(navigator.userAgent)) {
      setTimeout(() => {
        if (!document.hidden && document.hasFocus()) dire({ role: "assistant", content: SANS_PHOTO, local: true });
      }, 2500);
    }
  }

  async function regarder(fichier: File) {
    const attendu = demande === "bloque" || demande === "proteger" ? demande : "valable";
    relances.current = 0;
    setDemande(null);
    dire({ role: "user", content: "Voici une photo." });
    setOccupe(true);
    try {
      let lu: PhotoLue | { error?: string } = { code: await qrDuTicket(fichier) };
      if (!("code" in lu && lu.code)) {
        const image = await reduirePhoto(fichier).catch(() => "");
        lu = image ? await (await envoyer("/noura/photo", { routerId, image })).json() : { error: "Cette photo ne s'ouvre pas. Reprenez-la, ou tapez le code." };
      }
      if ("code" in lu) {
        setCodeLu(lu.code);
        if (attendu === "proteger") setAProteger(lu.code);
        setDemande(attendu);
        return repondre({ content: PHOTO_LUE, local: true });
      }
      if ("texte" in lu) return repondre({ content: lu.texte });
      setDemande(attendu);
      repondre({ content: ("error" in lu && lu.error) || HORS_LIGNE, local: true });
    } catch {
      dire({ role: "assistant", content: HORS_LIGNE, local: true });
    } finally {
      setOccupe(false);
    }
  }

  function demanderAuResponsable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void traiter("Demander au responsable", async () => {
      const r = (await (await envoyer("/noura/demande", { routerId, mac: lireMac(), message: f.get("message"), phone: f.get("phone"), code: codeRefuse })).json()) as { id?: string; texte?: string; error?: string };
      if (r.id) setAttente(r.id);
      return { content: r.texte ?? r.error ?? HORS_LIGNE };
    });
  }

  const suivre = useRef(async () => {});
  useEffect(() => {
    suivre.current = async () => {
      if (!attente || occupe) return;
      const r = (await fetch(`${base}/noura/demande?id=${attente}`).then((x) => x.json()).catch(() => ({}))) as { statut?: string | null };
      if (r.statut === "accepted") {
        setAttente(null);
        await memeTelephone("Réponse du responsable");
      } else if (r.statut === "refused" || r.statut === null) {
        setAttente(null);
        repondre({ content: "Le responsable n'a pas pu reconnaître ce ticket. Voyez avec lui directement, avec votre reçu si vous l'avez encore.", local: true });
      }
    };
  });
  useEffect(() => {
    if (!attente) return;
    const id = setInterval(() => void suivre.current(), 10_000);
    return () => clearInterval(id);
  }, [attente]);

  function ecrire(e: FormEvent) {
    e.preventDefault();
    vocal.current = false;
    taire();
    void demander(question.trim());
  }

  async function demander(texte: string) {
    if (!texte || occupe) return;
    relances.current = 0;
    setQuestion("");
    // Ce que les boutons savent faire n'attend pas le modèle.
    const visee = lireDemande(texte);
    if ((visee === "perdu" || visee === "oublie" || visee === "deconnecte") && lireMac()) return memeTelephone(texte, visee === "deconnecte");
    setDemande(visee === "oublie" || visee === "deconnecte" ? "perdu" : visee);
    if (visee) {
      dire({ role: "user", content: texte, local: true });
      return repondre({ content: GUIDE[visee], local: true });
    }
    // Les réponses des boutons ne partent pas au modèle : il n'a pas à les connaître.
    const fil = [...messages.filter((m) => !m.local), { role: "user" as const, content: texte }].slice(-9);
    dire({ role: "user", content: texte });
    setOccupe(true);
    try {
      const res = await envoyer("/noura", { routerId, messages: fil.map(({ role, content }) => ({ role, content: content.slice(0, 600) })) });
      if (!res.ok || !res.body) {
        const r = (await res.json().catch(() => ({}))) as { error?: string };
        return repondre({ content: r.error ?? HORS_LIGNE, local: true });
      }
      const lecteur = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let reponse = "";
      dire({ role: "assistant", content: "" });
      for (let bout = await lecteur.read(); !bout.done; bout = await lecteur.read()) {
        reponse += bout.value;
        const content = reponse.replace(/\*\*/g, "");
        setMessages((l) => [...l.slice(0, -1), { role: "assistant", content }]);
      }
      if (reponse.trim()) void direPuisEcouter(reponse);
      if (!reponse.trim()) setMessages((l) => [...l.slice(0, -1), { role: "assistant", content: HORS_LIGNE, local: true }]);
    } catch {
      dire({ role: "assistant", content: HORS_LIGNE, local: true });
    } finally {
      setOccupe(false);
    }
  }

  const micro = useMicro(
    "fr",
    (texte) => void demander(texte),
    (raison, message) => {
      if (raison === "refus" || raison === "panne") microCoupe.current = true;
      // Ouvert par elle-même, le micro échoue sans bruit : les boutons sont là.
      if (raison === "personne" || !manuel.current) return;
      dire({ role: "assistant", content: raison === "refus" ? SANS_MICRO : message, local: true });
    },
    () => {},
    adresse,
  );

  function parler() {
    if (micro.etat === "ecoute") return micro.finir(true);
    taire();
    manuel.current = true;
    microCoupe.current = false;
    relances.current = 0;
    choisirMainsLibres(true);
    if (!micro.disponible) return dire({ role: "assistant", content: SANS_MICRO, local: true });
    // iOS : le son des réponses doit être autorisé par ce geste.
    deverrouiller();
    vocal.current = true;
    void micro.demarrer(true);
  }

  /** Elle engage la conversation, dès que le navigateur la laisse parler. */
  const commencer = useRef(() => {});
  useEffect(() => {
    ecouter.current = () => {
      // Un code ou une demande se tape : pas de micro ouvert pendant ce temps.
      if (!vocal.current || microCoupe.current || !micro.disponible || occupe || question || document.hidden || attente || attenteSms || (demande && demande !== "perdu")) return;
      manuel.current = false;
      void micro.demarrer(true);
    };
    commencer.current = () => void direPuisEcouter(ACCUEIL);
  });

  const { finir } = micro;
  useEffect(() => {
    if (!conversation || !mainsLibres || vocal.current) return;
    let perime = false;
    void sonPermis().then((permis) => {
      if (perime || vocal.current) return;
      if (!permis) return setAttendGeste(true);
      vocal.current = true;
      commencer.current();
    });
    return () => {
      perime = true;
    };
  }, [conversation, mainsLibres]);
  useEffect(() => {
    if (!attendGeste) return;
    const geste = (e: MouseEvent) => {
      setAttendGeste(false);
      deverrouiller();
      vocal.current = true;
      // Il a déjà choisi : on ne lui récite pas l'accueil.
      if (!(e.target as Element).closest("button, a, input, select, label")) commencer.current();
    };
    window.addEventListener("click", geste, { once: true, capture: true });
    return () => window.removeEventListener("click", geste, { capture: true });
  }, [attendGeste]);
  // Page quittée : ni micro ni voix derrière.
  useEffect(() => {
    const quitter = () => {
      if (!document.hidden) return;
      finir(false);
      taire();
    };
    document.addEventListener("visibilitychange", quitter);
    return () => document.removeEventListener("visibilitychange", quitter);
  }, [finir, taire]);

  const relancer = useRef(() => {});
  useEffect(() => {
    relancer.current = () => {
      if (!vocal.current || document.hidden || attente || attenteSms || demande === "responsable" || demande === "proteger" || relances.current >= RELANCES.length) return;
      const content = demande === "bloque" || demande === "valable" ? RELANCE_CODE : RELANCES[relances.current];
      relances.current++;
      repondre({ content, local: true });
    };
  });
  const calme = !occupe && !question && !attendGeste && cle === null && micro.etat === "repos";
  useEffect(() => {
    if (!calme) return;
    const id = setTimeout(() => relancer.current(), demande ? 25_000 : 9_000);
    return () => clearTimeout(id);
  }, [calme, demande, messages.length]);

  function choisir(id: Demande) {
    // Ces deux-là n'ont rien à demander : Noura cherche tout de suite.
    if (id === "oublie" || id === "deconnecte") {
      finir(false);
      taire();
      return void memeTelephone(id === "oublie" ? "Je ne me souviens plus de mon code" : "Mon ticket est déconnecté du Wi-Fi", id === "deconnecte");
    }
    const ouvre = demande !== id;
    relances.current = 0;
    finir(false);
    setCodeLu("");
    setDemande(ouvre ? id : null);
    if (ouvre && vocal.current) void lire(GUIDE[id], 0);
  }

  function basculerVoix() {
    if (mainsLibres) {
      vocal.current = false;
      setAttendGeste(false);
      finir(false);
      taire();
      return choisirMainsLibres(false);
    }
    deverrouiller();
    vocal.current = true;
    choisirMainsLibres(true);
    commencer.current();
  }

  const champNumero = (id: string, libelle: string) => (
    <>
      <label htmlFor={id} className={s.libelle}>{libelle}</label>
      <div className={s.numero}>
        <select name="dial" defaultValue={indicatif} aria-label="Pays du numéro" className={s.champ}>
          {pays.map((p) => <option key={p.n} value={p.d}>{p.f} {p.d}</option>)}
        </select>
        <input id={id} name="phone" type="tel" inputMode="tel" autoComplete="tel" required minLength={7} placeholder="07 00 00 00 00" className={s.champ} />
      </div>
    </>
  );
  const champSecret = (id: string, requis: boolean) => (
    <input id={id} name="secret" required={requis} inputMode="numeric" pattern="[0-9]{4}" title="4 chiffres" maxLength={4} autoComplete="off" placeholder="4 chiffres" className={`${s.champ} ${s.code}`} />
  );
  const boutonPhoto = conversation && (
    <button type="button" onClick={() => photographier()} className={s.bouton}>
      <Camera aria-hidden="true" className={s.avant} /> Photographier le ticket
    </button>
  );

  return (
    <main className={`theme-slate ${s.page}`}>
      <div className={s.colonne}>
      <header className={s.entete}>
        {portail && (
          <a href={portail} aria-label="Revenir au portail" className={s.rond}>
            <ArrowLeft aria-hidden="true" />
          </a>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà optimisée */}
        <img src={NOURA} alt="" className={s.photo} />
        <div className={s.identite}>
          <h1>Noura</h1>
          <p>Assistante IA du Wi-Fi {zone}</p>
        </div>
        {conversation && (
          <button type="button" onClick={basculerVoix} aria-label={mainsLibres ? "Couper la voix de Noura" : "Activer la voix de Noura"} className={s.rond}>
            {mainsLibres ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>
        )}
      </header>

      <div ref={fil} className={s.fil} aria-live="polite" onInput={() => (relances.current = RELANCES.length)}>
        <p className={s.bulle}>{ACCUEIL}</p>
        {attendGeste && (
          <p className={`${s.etat} ${s.invite}`}>
            <Volume2 aria-hidden="true" /> Touchez l&apos;écran pour parler avec moi.
          </p>
        )}
        <div className={s.choix}>
          {(
            [
              ["perdu", "J'ai perdu mon ticket", KeyRound],
              ["oublie", "J'ai oublié mon code", CircleHelp],
              ["deconnecte", "Mon ticket est déconnecté", WifiOff],
              ["bloque", "Mon ticket est bloqué", LockKeyhole],
              ["valable", "Mon ticket est-il valable\u00a0?", BadgeCheck],
              ["responsable", "Demander au responsable", MessageCircleQuestion],
              ["proteger", "Protéger mon ticket", ShieldCheck],
            ] as const
          ).map(([id, libelle, Icone]) => (
            <button
              key={id}
              type="button"
              disabled={occupe}
              aria-expanded={demande === id}
              onClick={() => choisir(id)}
              className={s.tuile}
            >
              <Icone aria-hidden="true" />
              {libelle}
            </button>
          ))}
          {conversation && (
            <button type="button" disabled={occupe} onClick={() => photographier()} className={s.tuile}>
              <Camera aria-hidden="true" />
              Photographier mon ticket
            </button>
          )}
        </div>
        {conversation && <p className={s.aide}>La photo est lue par une IA. SafeLinkHub ne la garde pas.</p>}
        <input
          ref={appareil}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const fichier = e.target.files?.[0];
            e.target.value = ""; // la même photo peut être reprise
            if (fichier) void regarder(fichier);
          }}
        />

        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? s.moi : undefined}>
            <div className={s.bulle}>
              {m.content || "…"}
              {m.code && <p className={`${s.ticket} ${s.code}`}>{m.code}</p>}
              {m.motDePasse && <p className={s.secret}>Mot de passe : <strong className={s.code}>{m.motDePasse}</strong></p>}
              {m.code && m.bloque && (
                <button type="button" disabled={occupe} onClick={() => void traiterCode(m.code!, false)} className={`${s.bouton} ${s.principal}`}>Débloquer</button>
              )}
              {m.code && !m.bloque && m.loginUrl && (
                <a href={lienConnexion(m.loginUrl, m.code, m.motDePasse)} className={`${s.bouton} ${s.principal}`}>Me connecter</a>
              )}
              {m.proteger && m.code && (
                <button type="button" disabled={occupe} onClick={() => { setAProteger(m.code!); choisir("proteger"); }} className={s.bouton}>Protéger ce ticket</button>
              )}
              {m.sms && parSms && (
                <button type="button" disabled={occupe} onClick={() => void ticketProtege("Code secret oublié", { ...parSms, sms: true })} className={s.bouton}>Code secret oublié : recevoir un SMS</button>
              )}
              {m.demande && !attente && demande !== "responsable" && (
                <button type="button" disabled={occupe} onClick={() => choisir("responsable")} className={s.bouton}>Demander au responsable</button>
              )}
            </div>
          </div>
        ))}
        {demande === "perdu" && (
          <form onSubmit={ticketPerdu} className={s.carte}>
            <button type="button" onClick={() => void memeTelephone()} className={`${s.bouton} ${s.principal}`}>Chercher avec ce téléphone</button>
            <p className={s.aide}>Pour tous les tickets déjà utilisés ici : achetés chez un vendeur ou payés par Mobile Money. Pas besoin de numéro.</p>
            <p className={`${s.libelle} ${s.filet}`}>Ou avec votre numéro</p>
            {champNumero("noura-tel", "Numéro")}
            <label htmlFor="noura-secret" className={s.libelle}>Code secret <span className={s.leger}>(si votre ticket est protégé)</span></label>
            {champSecret("noura-secret", false)}
            <p className={s.aide}>Payé par Mobile Money : laissez le code secret vide, votre ticket part par message au numéro du paiement.</p>
            <button className={s.bouton}>Chercher avec ce numéro</button>
            <p className={`${s.libelle} ${s.filet}`}>Toujours rien ?</p>
            <button type="button" onClick={() => choisir("responsable")} className={s.bouton}>Demander au responsable</button>
          </form>
        )}
        {(demande === "bloque" || demande === "valable") && (
          <form key={demande} onSubmit={(e) => verifierCode(e, demande === "valable")} className={s.carte}>
            <label htmlFor="noura-code" className={s.libelle}>Code écrit sur le ticket</label>
            <input key={codeLu} id="noura-code" name="code" required minLength={3} maxLength={32} defaultValue={codeLu} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} className={`${s.champ} ${s.code}`} />
            {boutonPhoto}
            <p className={s.aide}>{demande === "valable" ? "Je réponds oui ou non, et jusqu'à quand." : "Depuis le premier téléphone qui l'a connecté : je déconnecte l'autre appareil. Deux fois par jour au plus."}</p>
            <button className={`${s.bouton} ${s.principal}`}>{demande === "valable" ? "Vérifier" : "Vérifier et débloquer"}</button>
          </form>
        )}

        {demande === "proteger" && (
          <form onSubmit={proteger} className={s.carte}>
            <label htmlFor="noura-p-code" className={s.libelle}>Code écrit sur le ticket</label>
            <input key={aProteger} id="noura-p-code" name="code" required minLength={3} maxLength={32} defaultValue={aProteger} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} className={`${s.champ} ${s.code}`} />
            {boutonPhoto}
            {champNumero("noura-p-tel", "Votre numéro")}
            <label htmlFor="noura-p-secret" className={s.libelle}>Choisissez un code secret de 4 chiffres</label>
            {champSecret("noura-p-secret", true)}
            <p className={s.aide}>Gratuit et sans SMS. Votre numéro sert seulement à retrouver ce ticket ; il est effacé après 45 jours. N&apos;utilisez pas le code secret de votre Mobile Money.</p>
            <button className={`${s.bouton} ${s.principal}`}>Protéger ce ticket</button>
          </form>
        )}
        {attenteSms && parSms && !occupe && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ticketProtege("Code reçu par SMS", { ...parSms, codeSms: new FormData(e.currentTarget).get("sms") });
            }}
            className={s.carte}
          >
            <label htmlFor="noura-sms" className={s.libelle}>Code reçu par SMS</label>
            <input id="noura-sms" name="sms" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} className={`${s.champ} ${s.code}`} />
            <button className={`${s.bouton} ${s.principal}`}>Retrouver mon ticket</button>
          </form>
        )}
        {demande === "responsable" && (
          <form onSubmit={demanderAuResponsable} className={s.carte}>
            <label htmlFor="noura-message" className={s.libelle}>Quel ticket, et quand l&apos;avez-vous acheté ?</label>
            <textarea id="noura-message" name="message" required minLength={5} maxLength={300} rows={3} placeholder="Ex. : ticket d'une semaine, acheté samedi à la boutique" className={s.champ} />
            <label htmlFor="noura-joindre" className={s.libelle}>Votre numéro <span className={s.leger}>(facultatif)</span></label>
            <input id="noura-joindre" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24} className={s.champ} />
            <p className={s.aide}>{codeRefuse ? `Le code ${codeRefuse} part avec la demande. ` : ""}Le responsable voit ce message et choisit votre ticket.</p>
            <button className={`${s.bouton} ${s.principal}`}>Envoyer la demande</button>
          </form>
        )}
        {attente && !occupe && (
          <p className={s.etat}>
            <Loader2 aria-hidden="true" className={s.tourne} /> J&apos;attends la réponse du responsable…
          </p>
        )}

        {occupe && (
          <p className={s.etat}>
            <Loader2 aria-hidden="true" className={s.tourne} /> Je regarde…
          </p>
        )}
        <div ref={bas} />
      </div>

      {conversation && (
        <form onSubmit={ecrire} className={s.saisie}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={600} aria-label="Votre question" placeholder={micro.etat === "ecoute" ? "Je vous écoute…" : micro.etat === "transcription" ? "J'écris ce que vous avez dit…" : "Écrivez ou parlez"} className={s.champ} />
          <button type="button" onClick={() => photographier(true)} disabled={occupe} aria-label="Envoyer une image déjà prise" className={s.rond}>
            <ImageIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={parler}
            disabled={occupe || micro.etat === "transcription"}
            aria-label={micro.etat === "ecoute" ? "Envoyer le message vocal" : "Parler à Noura"}
            className={`${s.rond} ${micro.etat === "ecoute" ? s.ecoute : s.fonce}`}
          >
            {micro.etat === "ecoute" ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
          </button>
          <button disabled={occupe || !question.trim()} aria-label="Envoyer" className={`${s.rond} ${s.lime}`}>
            <ArrowUp aria-hidden="true" />
          </button>
        </form>
      )}
      </div>
    </main>
  );
}
