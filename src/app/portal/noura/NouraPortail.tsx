"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUp, BadgeCheck, KeyRound, Loader2, LockKeyhole, Mic, Square } from "lucide-react";
import { NOURA } from "@/components/support/support-chat-ui";
import { deverrouiller } from "@/components/support/noura-ecran";
import { useLecture, useMicro } from "@/components/support/use-voix";
import { lireDemande, phraseTicketPerdu, type Demande, type ReponseTicketPerdu } from "@/lib/portal/ticket-perdu";

type Message = { role: "user" | "assistant"; content: string; code?: string; loginUrl?: string | null; local?: boolean };

const SANS_MICRO =
  "Cette fenêtre Wi-Fi ne donne pas accès au micro. Touchez le micro de votre clavier pour dicter, ou restez sur ce Wi-Fi et ouvrez le portail dans Chrome ou Safari.";
const GUIDE: Record<Demande, string> = {
  perdu: "D'accord, cherchons votre ticket. Touchez « Chercher avec ce téléphone », ou donnez le numéro de l'achat en ligne.",
  bloque: "D'accord. Tapez le code du ticket, et je regarde ce qui le bloque.",
  valable: "D'accord. Tapez le code du ticket, et je vous dis s'il est valable.",
};
const HORS_LIGNE = "Je n'arrive pas à joindre le serveur. Restez connecté à ce Wi-Fi et réessayez.";

/** Le MAC arrive après « # », posé par la bulle du portail. */
const lireMac = () => new URLSearchParams(window.location.hash.slice(1)).get("mac") ?? "";

function lienConnexion(loginUrl: string, code: string) {
  const url = new URL(loginUrl);
  url.searchParams.set("username", code);
  url.searchParams.set("password", code);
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
  const bas = useRef<HTMLDivElement>(null);
  const dire = (m: Message) => setMessages((l) => [...l, m]);
  const base = `/api/portal/${encodeURIComponent(slug)}`;
  /** La dernière question a été dite : la réponse se dit aussi. */
  const vocal = useRef(false);
  const adresse = (quoi: "voix" | "parole") => `${base}/noura/${quoi}?routerId=${encodeURIComponent(routerId)}`;
  const { lire, taire } = useLecture("fr", adresse);
  useEffect(() => {
    if (messages.length) bas.current?.scrollIntoView({ block: "end" });
  }, [messages, occupe, demande]);

  const repondre = (m: Omit<Message, "role">) => {
    dire({ role: "assistant", ...m });
    if (vocal.current) void lire(m.content, 0);
  };

  const envoyer = (chemin: string, corps: unknown) =>
    fetch(base + chemin, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });

  async function traiter(titre: string, action: () => Promise<Omit<Message, "role">>) {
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

  const memeTelephone = () =>
    traiter("Retrouver mon ticket avec ce téléphone", async () => {
      const r = (await (await envoyer("/noura/telephone", { routerId, mac: lireMac() })).json()) as { texte?: string; code?: string; error?: string };
      return { content: r.texte ?? r.error ?? HORS_LIGNE, code: r.code, loginUrl: portail };
    });

  function verifierCode(e: FormEvent<HTMLFormElement>, verifier: boolean) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").trim();
    void traiter(verifier ? "Mon ticket est-il valable ?" : "Mon ticket est bloqué", async () => {
      const r = (await (await envoyer("/noura/ticket", { code, verifier, routerId, mac: lireMac() })).json()) as { texte?: string; ok?: boolean; error?: string };
      return { content: r.texte ?? r.error ?? HORS_LIGNE, ...(r.ok && { code, loginUrl: portail }) };
    });
  }

  function ecrire(e: FormEvent) {
    e.preventDefault();
    vocal.current = false;
    taire();
    void demander(question.trim());
  }

  async function demander(texte: string) {
    if (!texte || occupe) return;
    setQuestion("");
    // Ce que les boutons savent faire n'attend pas le modèle.
    const visee = lireDemande(texte);
    setDemande(visee);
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
      if (reponse.trim() && vocal.current) void lire(reponse, 0);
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
      if (raison !== "personne") dire({ role: "assistant", content: raison === "refus" ? SANS_MICRO : message, local: true });
    },
    () => {},
    adresse,
  );

  function parler() {
    if (micro.etat === "ecoute") return micro.finir(true);
    taire();
    if (!micro.disponible) return dire({ role: "assistant", content: SANS_MICRO, local: true });
    // iOS : le son des réponses doit être autorisé par ce geste.
    deverrouiller();
    vocal.current = true;
    void micro.demarrer(true);
  }

  const bulle = "max-w-[88%] whitespace-pre-line rounded-2xl px-4 py-3 text-[15px] leading-relaxed";
  const choix = "flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-semibold leading-snug";

  return (
    <main className="theme-slate h-dvh text-ink">
      <div className="flex h-full flex-col bg-clay">
      <header className="flex items-center gap-3 bg-slate-deep px-3 py-2.5 text-paper">
        {portail && (
          <a href={portail} aria-label="Revenir au portail" className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
          </a>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà optimisée */}
        <img src={NOURA} alt="" className="h-11 w-11 shrink-0 rounded-full border-2 border-brand object-cover" />
        <div className="min-w-0">
          <h1 className="text-base font-semibold leading-tight">Noura</h1>
          <p className="truncate text-xs opacity-80">Assistante IA du Wi-Fi {zone}</p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-lg flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        <p className={`${bulle} bg-paper`}>Bonjour, je suis Noura. Comment puis-je vous aider ?</p>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["perdu", "J'ai perdu mon ticket", KeyRound],
              ["bloque", "Mon ticket est bloqué", LockKeyhole],
              ["valable", "Mon ticket est-il valable ?", BadgeCheck],
            ] as const
          ).map(([id, libelle, Icone]) => (
            <button
              key={id}
              type="button"
              disabled={occupe}
              aria-expanded={demande === id}
              onClick={() => setDemande(demande === id ? null : id)}
              className={`${choix} last:col-span-2 ${demande === id ? "border-ink bg-brand" : "border-line bg-paper"} disabled:opacity-50`}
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
              {m.code && m.loginUrl && (
                <a href={lienConnexion(m.loginUrl, m.code)} className="btn btn-md btn-primary mt-3 w-full">Me connecter</a>
              )}
            </div>
          </div>
        ))}
        {demande === "perdu" && (
          <form onSubmit={ticketPerdu} className="space-y-3 rounded-2xl bg-paper p-4">
            <button type="button" onClick={memeTelephone} className="btn btn-md btn-primary w-full">Chercher avec ce téléphone</button>
            <p className="text-xs text-ink-soft">Ticket papier ou en ligne, déjà utilisé sur ce téléphone.</p>
            <label htmlFor="noura-tel" className="block border-t border-line pt-3 text-sm font-semibold">Ou le numéro de l&apos;achat en ligne</label>
            <div className="flex gap-2">
              <select name="dial" defaultValue={indicatif} aria-label="Pays du numéro" className="field w-28 shrink-0">
                {pays.map((p) => <option key={p.n} value={p.d}>{p.f} {p.d}</option>)}
              </select>
              <input id="noura-tel" name="phone" type="tel" inputMode="tel" autoComplete="tel" required minLength={7} placeholder="07 00 00 00 00" className="field min-w-0 flex-1" />
            </div>
            <p className="text-xs text-ink-soft">Le code part par message à ce numéro.</p>
            <button className="btn btn-md btn-outline w-full">Envoyer le code à ce numéro</button>
          </form>
        )}
        {(demande === "bloque" || demande === "valable") && (
          <form key={demande} onSubmit={(e) => verifierCode(e, demande === "valable")} className="space-y-3 rounded-2xl bg-paper p-4">
            <label htmlFor="noura-code" className="block text-sm font-semibold">Code écrit sur le ticket</label>
            <input id="noura-code" name="code" required minLength={3} maxLength={32} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} className="field w-full font-mono" />
            <p className="text-xs text-ink-soft">{demande === "valable" ? "Je réponds oui ou non, et jusqu'à quand." : "S'il est resté attaché à un ancien téléphone, je le détache."}</p>
            <button className="btn btn-md btn-primary w-full">{demande === "valable" ? "Vérifier" : "Vérifier et débloquer"}</button>
          </form>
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
