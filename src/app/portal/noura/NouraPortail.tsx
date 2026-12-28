"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUp, BadgeCheck, CircleHelp, KeyRound, Loader2, LockKeyhole, MessageCircleQuestion, Mic, Square, Volume2, VolumeX, WifiOff } from "lucide-react";
import { NOURA } from "@/components/support/support-chat-ui";
import { choisirMainsLibres, deverrouiller, sonPermis, useMainsLibres } from "@/components/support/noura-ecran";
import { useLecture, useMicro } from "@/components/support/use-voix";
import { lireDemande, phraseTicketPerdu, type Demande, type ReponseTicketPerdu } from "@/lib/portal/ticket-perdu";

type Message = { role: "user" | "assistant"; content: string; code?: string; motDePasse?: string; loginUrl?: string | null; bloque?: boolean; demande?: boolean; local?: boolean };

const ACCUEIL = "Bonjour, je suis Noura, votre assistante Wi-Fi. Dites-moi ce qui vous arrive : ticket perdu, oublié, déconnecté ou bloqué ?";
/** Le client se tait : deux relances, puis elle attend. */
const RELANCES = [
  "Je suis toujours là. Avez-vous perdu votre ticket, ou est-ce qu'il est bloqué ?",
  "Prenez votre temps. Touchez un bouton, ou touchez le micro quand vous voulez me parler.",
];
const RELANCE_CODE = "Je vous attends. Recopiez le code du ticket, lettre par lettre, puis touchez le bouton.";
const SANS_MICRO =
  "Cette fenêtre Wi-Fi ne donne pas accès au micro. Touchez le micro de votre clavier pour dicter, ou restez sur ce Wi-Fi et ouvrez le portail dans Chrome ou Safari.";
const GUIDE: Record<Demande, string> = {
  perdu: "D'accord, cherchons votre ticket. Touchez d'abord « Chercher avec ce téléphone » : ça marche pour tous les tickets.",
  oublie: "Pas de souci. Je cherche avec votre téléphone, sans le code.",
  deconnecte: "D'accord. Je regarde pourquoi votre ticket s'est déconnecté.",
  bloque: "D'accord. Tapez le code du ticket, et je regarde ce qui le bloque.",
  valable: "D'accord. Tapez le code du ticket, et je vous dis s'il est valable.",
  responsable: "D'accord. Écrivez quel ticket vous aviez et quand vous l'avez acheté. Le responsable vous répond ici même.",
};
const HORS_LIGNE = "Je n'arrive pas à joindre le serveur. Restez connecté à ce Wi-Fi et réessayez.";

/** Le MAC arrive après « # », posé par la bulle du portail. */
const lireMac = () => new URLSearchParams(window.location.hash.slice(1)).get("mac") ?? "";
/** Les derniers codes saisis sur ce téléphone, par le même chemin. */
const lireCodes = () => (new URLSearchParams(window.location.hash.slice(1)).get("codes") ?? "").split(",").filter(Boolean);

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
  const bas = useRef<HTMLDivElement>(null);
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
    if (messages.length) bas.current?.scrollIntoView({ block: "end" });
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
    void traiter("J'ai perdu mon ticket", async () => {
      const r = (await (await envoyer("/recover-code", { phone: f.get("phone"), dialCode: f.get("dial"), mac: lireMac() })).json()) as ReponseTicketPerdu;
      if (r.code) return { content: "Je reconnais ce téléphone, c'est bien lui qui a acheté. Voici votre code :", code: r.code, loginUrl: r.loginUrl };
      return { content: r.error && r.found === undefined ? r.error : phraseTicketPerdu(r).texte };
    });
  }

  const memeTelephone = (titre = "Retrouver mon ticket avec ce téléphone", deconnecte = false) =>
    traiter(titre, async () => {
      const r = (await (await envoyer("/noura/telephone", { routerId, mac: lireMac(), codes: lireCodes(), deconnecte })).json()) as { texte?: string; code?: string; motDePasse?: string; bloque?: boolean; demande?: boolean; error?: string };
      // Rien par l'appareil : reste le numéro de l'achat.
      if (!r.code) setDemande("perdu");
      return { content: r.texte ?? r.error ?? HORS_LIGNE, code: r.code, motDePasse: r.motDePasse, bloque: r.bloque, demande: r.demande, loginUrl: portail };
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
      return { content: r.texte ?? r.error ?? HORS_LIGNE, demande: r.demande, ...(r.ok && { code: r.code ?? code, loginUrl: portail }) };
    });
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
      if (!vocal.current || microCoupe.current || !micro.disponible || occupe || question || document.hidden || attente || (demande && demande !== "perdu")) return;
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
      if (!vocal.current || document.hidden || attente || demande === "responsable" || relances.current >= RELANCES.length) return;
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

  const bulle = "max-w-[88%] whitespace-pre-line rounded-2xl px-4 py-3 text-[15px] leading-relaxed";
  const choix = "flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-semibold leading-snug";

  return (
    <main className="theme-slate h-screen text-ink supports-[height:100dvh]:h-dvh">
      <div className="flex h-full flex-col bg-clay">
      <header className="flex items-center gap-3 bg-slate-deep px-3 py-2.5 text-paper">
        {portail && (
          <a href={portail} aria-label="Revenir au portail" className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
          </a>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà optimisée */}
        <img src={NOURA} alt="" className="h-11 w-11 shrink-0 rounded-full border-2 border-brand object-cover" />
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold leading-tight">Noura</h1>
          <p className="truncate text-xs opacity-80">Assistante IA du Wi-Fi {zone}</p>
        </div>
        {conversation && (
          <button type="button" onClick={basculerVoix} aria-label={mainsLibres ? "Couper la voix de Noura" : "Activer la voix de Noura"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
            {mainsLibres ? <Volume2 aria-hidden="true" className="h-5 w-5" /> : <VolumeX aria-hidden="true" className="h-5 w-5" />}
          </button>
        )}
      </header>

      <div className="mx-auto w-full max-w-lg flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite" onInput={() => (relances.current = RELANCES.length)}>
        <p className={`${bulle} bg-paper`}>{ACCUEIL}</p>
        {attendGeste && (
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Volume2 aria-hidden="true" className="h-4 w-4" /> Touchez l&apos;écran pour parler avec moi.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["perdu", "J'ai perdu mon ticket", KeyRound],
              ["oublie", "J'ai oublié mon code", CircleHelp],
              ["deconnecte", "Mon ticket est déconnecté", WifiOff],
              ["bloque", "Mon ticket est bloqué", LockKeyhole],
              ["valable", "Mon ticket est-il valable ?", BadgeCheck],
              ["responsable", "Demander au responsable", MessageCircleQuestion],
            ] as const
          ).map(([id, libelle, Icone]) => (
            <button
              key={id}
              type="button"
              disabled={occupe}
              aria-expanded={demande === id}
              onClick={() => choisir(id)}
              className={`${choix} ${demande === id ? "border-ink bg-brand" : "border-line bg-paper"} disabled:opacity-50`}
            >
              <Icone aria-hidden="true" className="h-5 w-5 shrink-0" />
              {libelle}
            </button>
          ))}
        </div>

        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            <div className={`${bulle} ${m.role === "user" ? "bg-slate-deep text-paper" : "bg-paper"}`}>
              {m.content || "…"}
              {m.code && <p className="mt-2 rounded-lg bg-clay px-3 py-2 text-center font-mono text-xl font-bold tracking-widest">{m.code}</p>}
              {m.motDePasse && <p className="mt-2 text-center text-sm">Mot de passe : <span className="font-mono font-bold">{m.motDePasse}</span></p>}
              {m.code && m.bloque && (
                <button type="button" disabled={occupe} onClick={() => void traiterCode(m.code!, false)} className="btn btn-md btn-primary mt-3 w-full">Débloquer</button>
              )}
              {m.code && !m.bloque && m.loginUrl && (
                <a href={lienConnexion(m.loginUrl, m.code, m.motDePasse)} className="btn btn-md btn-primary mt-3 w-full">Me connecter</a>
              )}
              {m.demande && !attente && demande !== "responsable" && (
                <button type="button" disabled={occupe} onClick={() => choisir("responsable")} className="btn btn-md btn-outline mt-3 w-full">Demander au responsable</button>
              )}
            </div>
          </div>
        ))}
        {demande === "perdu" && (
          <form onSubmit={ticketPerdu} className="space-y-3 rounded-2xl bg-paper p-4">
            <button type="button" onClick={() => void memeTelephone()} className="btn btn-md btn-primary w-full">Chercher avec ce téléphone</button>
            <p className="text-xs text-ink-soft">Pour tous les tickets déjà utilisés ici : achetés chez un vendeur ou payés par Mobile Money. Pas besoin de numéro.</p>
            <label htmlFor="noura-tel" className="block border-t border-line pt-3 text-sm font-semibold">Payé par Mobile Money avec un autre téléphone ?</label>
            <div className="flex gap-2">
              <select name="dial" defaultValue={indicatif} aria-label="Pays du numéro" className="field w-28 shrink-0">
                {pays.map((p) => <option key={p.n} value={p.d}>{p.f} {p.d}</option>)}
              </select>
              <input id="noura-tel" name="phone" type="tel" inputMode="tel" autoComplete="tel" required minLength={7} placeholder="07 00 00 00 00" className="field min-w-0 flex-1" />
            </div>
            <p className="text-xs text-ink-soft">Donnez le numéro du paiement : le code y part par message.</p>
            <button className="btn btn-md btn-outline w-full">Envoyer le code à ce numéro</button>
            <p className="border-t border-line pt-3 text-sm font-semibold">Toujours rien ?</p>
            <button type="button" onClick={() => choisir("responsable")} className="btn btn-md btn-outline w-full">Demander au responsable</button>
          </form>
        )}
        {(demande === "bloque" || demande === "valable") && (
          <form key={demande} onSubmit={(e) => verifierCode(e, demande === "valable")} className="space-y-3 rounded-2xl bg-paper p-4">
            <label htmlFor="noura-code" className="block text-sm font-semibold">Code écrit sur le ticket</label>
            <input id="noura-code" name="code" required minLength={3} maxLength={32} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} className="field w-full font-mono" />
            <p className="text-xs text-ink-soft">{demande === "valable" ? "Je réponds oui ou non, et jusqu'à quand." : "Depuis le premier téléphone qui l'a connecté : je déconnecte l'autre appareil. Deux fois par jour au plus."}</p>
            <button className="btn btn-md btn-primary w-full">{demande === "valable" ? "Vérifier" : "Vérifier et débloquer"}</button>
          </form>
        )}

        {demande === "responsable" && (
          <form onSubmit={demanderAuResponsable} className="space-y-3 rounded-2xl bg-paper p-4">
            <label htmlFor="noura-message" className="block text-sm font-semibold">Quel ticket, et quand l&apos;avez-vous acheté ?</label>
            <textarea id="noura-message" name="message" required minLength={5} maxLength={300} rows={3} placeholder="Ex. : ticket d'une semaine, acheté samedi à la boutique" className="field w-full" />
            <label htmlFor="noura-joindre" className="block text-sm font-semibold">Votre numéro <span className="font-normal text-ink-soft">(facultatif)</span></label>
            <input id="noura-joindre" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24} className="field w-full" />
            <p className="text-xs text-ink-soft">{codeRefuse ? `Le code ${codeRefuse} part avec la demande. ` : ""}Le responsable voit ce message et choisit votre ticket.</p>
            <button className="btn btn-md btn-primary w-full">Envoyer la demande</button>
          </form>
        )}
        {attente && !occupe && (
          <p className="flex items-center gap-2 text-sm text-ink-soft">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> J&apos;attends la réponse du responsable…
          </p>
        )}

        {occupe && (
          <p className="flex items-center gap-2 text-sm text-ink-soft">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> Je regarde…
          </p>
        )}
        <div ref={bas} />
      </div>

      {conversation && (
        <form onSubmit={ecrire} className="mx-auto flex w-full max-w-lg gap-2 p-3">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={600} aria-label="Votre question" placeholder={micro.etat === "ecoute" ? "Je vous écoute…" : micro.etat === "transcription" ? "J'écris ce que vous avez dit…" : "Écrivez ou parlez"} className="field min-w-0 flex-1" />
          <button
            type="button"
            onClick={parler}
            disabled={occupe || micro.etat === "transcription"}
            aria-label={micro.etat === "ecoute" ? "Envoyer le message vocal" : "Parler à Noura"}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-40 ${micro.etat === "ecoute" ? "bg-err text-paper" : "bg-slate-deep text-paper"}`}
          >
            {micro.etat === "ecoute" ? <Square aria-hidden="true" className="h-4 w-4 fill-current" /> : <Mic aria-hidden="true" className="h-5 w-5" />}
          </button>
          <button disabled={occupe || !question.trim()} aria-label="Envoyer" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-ink disabled:opacity-40">
            <ArrowUp aria-hidden="true" className="h-5 w-5" />
          </button>
        </form>
      )}
      </div>
    </main>
  );
}
