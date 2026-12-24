"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUp, ImagePlus, Loader2, Mic, Square, Volume2, X } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { parseAssistantBlocks, tokenizeAssistantInline } from "@/lib/ai/assistant-links";
import type { AgentCard } from "@/lib/ai/agent-card";
import { AGENT_MAX_CHARS, MAX_CHARS } from "@/lib/ai/chat-request";
import { etapeAgent, VOIX_UI } from "./agent-ui";
import { reduirePhoto } from "./photo";
import { AGENT_UI, NOURA, UI, type AssistantUiLocale } from "./support-chat-ui";
import { useLecture, useMicro } from "./use-voix";

/** Accès et correctifs : espace client seulement, jamais chargés sur le site public. */
const AgentCards = dynamic(() => import("./AgentCards"), { ssr: false });

/**
 * Le panneau de conversation — chargé À LA DEMANDE.
 *
 * Il est séparé du bouton parce que le composant est monté par le layout
 * RACINE : son code partirait sinon vers le portail captif, servi derrière le
 * walled-garden à des téléphones qui n'ont pas encore payé leur connexion.
 * Tant que personne n'ouvre l'assistant, rien de tout ceci n'est téléchargé.
 */
type Message = {
  role: "user" | "assistant";
  content: string;
  /** Question : photo jointe (data URL), et posée à la voix (la réponse est alors lue). */
  image?: string;
  vocal?: boolean;
  /** Réponse de l'agent : accès à afficher, correctif à appliquer. */
  cartes?: AgentCard[];
};
type LigneAgent = { etape?: string; routeur?: string; reply?: string; cartes?: AgentCard[]; error?: string };

/** Le texte du modèle, rendu en ÉLÉMENTS — jamais en HTML injecté. */
function Inline({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  return tokenizeAssistantInline(text).map((token, i) => {
    const content =
      token.kind === "link" ? (
        <Link href={token.href} onClick={onNavigate} className="font-medium text-brand-deep underline underline-offset-2">
          {token.value}
        </Link>
      ) : (
        token.value
      );
    if (token.style === "bold") return <strong key={i} className="font-semibold">{content}</strong>;
    if (token.style === "code") return <code key={i} className="font-mono text-[0.9em]">{content}</code>;
    return <span key={i}>{content}</span>;
  });
}

function AssistantText({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  const inline = (value: string) => <Inline text={value} onNavigate={onNavigate} />;
  return parseAssistantBlocks(text).map((block, i) => {
    if (block.kind === "p") return <p key={i}>{inline(block.text)}</p>;
    if (block.kind === "title") return <p key={i} className="font-semibold">{inline(block.text)}</p>;
    const items = block.items.map((item, j) => <li key={j}>{inline(item)}</li>);
    return block.kind === "ol" ? (
      <ol key={i} start={block.start} className="list-decimal space-y-1.5 pl-6 marker:font-semibold">{items}</ol>
    ) : (
      <ul key={i} className="list-disc space-y-1.5 pl-5">{items}</ul>
    );
  });
}

const BOUTON_CHAMP = "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink disabled:opacity-40";

/* Même condition que .chat-panel (globals.css) : téléphone, debout ou couché. */
const PLEIN_ECRAN = "(max-width: 639px), (max-height: 499px)";

export default function SupportChatPanel({
  open,
  locale,
  agent = false,
  onClose,
}: {
  open: boolean;
  locale: AssistantUiLocale;
  /** Espace client : l'agent connecté au compte, au lieu de l'assistant public. */
  agent?: boolean;
  onClose: () => void;
}) {
  const t = agent ? AGENT_UI[locale] : UI[locale];

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [etape, setEtape] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const v = VOIX_UI[locale];
  const maxChars = agent ? AGENT_MAX_CHARS : MAX_CHARS;
  const lecture = useLecture(locale);
  const { taire } = lecture;
  const micro = useMicro(locale, (texte) => ask(texte, { vocal: true }), setError);
  const photoRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const filRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // L'appelant recrée onClose à chaque rendu : par une ref, l'ouverture ne se rejoue pas.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  /* Plein écran, la conversation est MODALE : fond inerte, focus tenu, et le
     geste « retour » d'Android la ferme. En volet (tablette, ordinateur), elle
     ne l'est pas : on suit une étape dans la page tout en lisant la réponse. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const plein = window.matchMedia(PLEIN_ECRAN).matches;
    const racine = document.documentElement;
    const defilement = racine.style.overflow;
    if (plein) {
      // Pas de focus dans le champ : le clavier masquerait les suggestions.
      dialog.showModal();
      racine.style.overflow = "hidden";
    } else {
      dialog.show();
      // Au doigt (iPad), même raison : c'est l'utilisateur qui appelle le clavier.
      if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
    }

    /* Le clavier d'iOS et d'Android ne réduit que la zone VISIBLE : un panneau
       calé sur la page resterait derrière. On le cale sur visualViewport. */
    const visible = window.visualViewport;
    const suivre = () => {
      if (!visible || visible.scale > 1.01) return; // zoom des doigts : ne pas courir après
      dialog.style.setProperty("--vv-top", `${visible.offsetTop}px`);
      dialog.style.setProperty("--vv-h", `${visible.height}px`);
    };
    suivre();
    visible?.addEventListener("resize", suivre);
    visible?.addEventListener("scroll", suivre);

    const onKey = (e: KeyboardEvent) => {
      // Un panneau modal ouvert par-dessus garde Échap pour lui.
      if (e.key === "Escape" && !document.querySelector("dialog:modal")) closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      visible?.removeEventListener("resize", suivre);
      visible?.removeEventListener("scroll", suivre);
      racine.style.overflow = defilement;
      taire();
      dialog.close();
    };
  }, [open, taire]);

  /* La dernière question en haut du fil : une longue réponse se lit depuis son
     début. On fait défiler le fil lui-même ; scrollIntoView bougeait la page. */
  useEffect(() => {
    const fil = filRef.current;
    const questions = fil?.querySelectorAll<HTMLElement>("[data-question]");
    const derniere = questions?.[questions.length - 1];
    if (fil && derniere) fil.scrollTop = derniere.offsetTop - 16;
  }, [messages, streaming, error]);

  // Le champ grandit avec le texte (field-sizing manque aux iPhone d'avant 2025).
  useEffect(() => {
    const champ = inputRef.current;
    if (!champ) return;
    champ.style.height = "auto";
    if (draft) champ.style.height = `${champ.scrollHeight}px`;
  }, [draft]);

  /** Plein écran, la page demandée s'ouvrirait derrière la conversation. */
  const naviguer = useCallback(() => {
    if (dialogRef.current?.matches(":modal")) closeRef.current();
  }, []);

  // Une réponse en cours n'a plus de destinataire si le composant disparaît.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function joindre(fichier?: Blob | null) {
    if (!fichier) return;
    setError(null);
    try {
      setPhoto(await reduirePhoto(fichier));
      inputRef.current?.focus();
    } catch {
      setError(v.photoIllisible);
    }
  }

  async function ask(question: string, { vocal, image = photo ?? undefined, fil = messages }: { vocal?: boolean; image?: string; fil?: Message[] } = {}) {
    const trimmed = question.trim() || (image ? v.photoSeule : "");
    if (!trimmed || streaming) return;

    const historique: Message[] = [...fil, { role: "user", content: trimmed, image, vocal }];
    setMessages(historique);
    setDraft("");
    setPhoto(null);
    setError(null);
    setEtape(etapeAgent(locale));
    setStreaming(true);
    lecture.taire();

    const controller = new AbortController();
    abortRef.current = controller;

    /* Seuls les DERNIERS tours partent : la conversation entière grossirait la
       facture à chaque message, et l'assistant n'a pas besoin de plus pour
       guider. Tronqués à la limite du serveur : une longue réponse passée
       ferait refuser toutes les questions suivantes. Une seule photo part, la
       plus récente. */
    const derniers = historique.slice(-8);
    const avecPhoto = derniers.findLast((m) => m.image);
    const envoi = JSON.stringify({
      messages: derniers.map((m) => ({
        role: m.role,
        content: m.content.slice(0, maxChars),
        ...(m === avecPhoto ? { image: m.image } : {}),
      })),
      locale,
    });

    try {
      if (agent) {
        const response = await fetch("/api/admin/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: envoi,
        });
        if (!response.ok || !response.body) throw new Error((await response.json().catch(() => null))?.error ?? t.error);

        // Une ligne JSON par étape, puis la réponse.
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let tampon = "";
        let fin: LigneAgent = {};
        for (;;) {
          const { done, value } = await reader.read();
          tampon += decoder.decode(value, { stream: !done });
          const lignes = tampon.split("\n");
          tampon = lignes.pop() ?? "";
          for (const ligne of lignes) {
            fin = JSON.parse(ligne) as LigneAgent;
            if (fin.etape) setEtape(etapeAgent(locale, fin.etape, fin.routeur));
          }
          if (done) break;
        }
        const { reply, cartes } = fin;
        if (!reply) throw new Error(fin.error ?? t.error);
        setMessages([...historique, { role: "assistant", content: reply, cartes }]);
        if (vocal) void lecture.lire(reply, historique.length);
        return;
      }

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: envoi,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? t.error);
      }

      setMessages([...historique, { role: "assistant", content: "" }]);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const morceau = decoder.decode(value, { stream: true });
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + morceau };
          return next;
        });
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      // TypeError : réseau coupé ; son message est en anglais et n'aide personne.
      setError(err instanceof Error && !(err instanceof TypeError || err instanceof SyntaxError) ? err.message : t.error);
      // La réponse vide est retirée : une bulle blanche ne dit rien.
      setMessages((prev) => prev.filter((m) => !(m.role === "assistant" && !m.content)));
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  const dicter = agent && micro.disponible && micro.etat === "repos" && !draft.trim() && !photo;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t.title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="chat-panel flex-col overflow-hidden bg-paper text-ink open:flex"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line py-1.5 pl-4 pr-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
        {agent && <img src={NOURA} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-5 text-ink">{t.title}</p>
          <p className="chat-extra truncate text-[13px] leading-5 text-ink-soft">{t.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </header>

      <div
        ref={filRef}
        className="relative min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-[15px] leading-6 [overflow-wrap:anywhere]"
        aria-live="polite"
        aria-label={t.transcript}
      >
        {agent ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
            <img src={NOURA} alt={AGENT_UI[locale].portrait} width={72} height={72} className="h-18 w-18 shrink-0 rounded-full" />
            <p className="min-w-0 rounded-2xl rounded-tl-md bg-clay px-4 py-3 text-ink">{t.intro}</p>
          </div>
        ) : (
          <p className="text-ink-soft">{t.intro}</p>
        )}

        {messages.length === 0 && (
          <ul className="space-y-2">
            {t.suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => ask(s)}
                  className="min-h-12 w-full rounded-xl border border-line bg-paper px-4 py-2.5 text-left font-medium text-ink hover:bg-clay"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}

        {messages.map((m, i) =>
          m.role === "user" ? (
            <p
              key={i}
              data-question
              className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-slate-deep px-4 py-2.5 text-white"
            >
              {m.image && (
                // eslint-disable-next-line @next/next/no-img-element -- photo locale, en data URL
                <img src={m.image} alt={v.photoJointe} className="mb-2 max-h-56 w-auto rounded-xl" />
              )}
              {m.content}
            </p>
          ) : (
            <div key={i} className="space-y-2">
              <div className="w-fit max-w-full space-y-3 whitespace-pre-line rounded-2xl rounded-bl-md bg-clay px-4 py-3 text-ink">
                <AssistantText text={m.content} onNavigate={naviguer} />
                {/* Le curseur ne s'affiche que sur la bulle en cours d'écriture. */}
                {streaming && i === messages.length - 1 && (
                  <span aria-hidden="true" className="inline-block h-3.5 w-1.5 animate-pulse bg-ink-soft align-middle" />
                )}
                {agent && (
                  <button
                    type="button"
                    onClick={() => (lecture.cle === i ? taire() : void lecture.lire(m.content, i, true))}
                    aria-label={lecture.cle === i ? v.taire : v.lire}
                    className="-mb-2 -ml-2.5 -mt-1 grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:text-ink"
                  >
                    {lecture.cle === i ? <Square aria-hidden="true" className="h-4 w-4 fill-current" /> : <Volume2 aria-hidden="true" className="h-5 w-5" />}
                  </button>
                )}
              </div>
              {!!m.cartes?.length && <AgentCards cartes={m.cartes} onNavigate={naviguer} onAsk={ask} />}
            </div>
          ),
        )}

        {agent && streaming && (
          <p className="flex w-fit items-center gap-2.5 rounded-2xl rounded-bl-md bg-clay px-4 py-2.5 text-ink-soft">
            <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
            {etape}
          </p>
        )}

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-err-soft py-1.5 pl-4 pr-1.5 text-ink">
            <p className="py-1.5">{error}</p>
            {messages.at(-1)?.role === "user" ? (
              <button
                type="button"
                onClick={() => {
                  const { content, image, vocal } = messages[messages.length - 1];
                  ask(content, { image, vocal, fil: messages.slice(0, -1) });
                }}
                className={buttonClass({ variant: "outline" })}
              >
                {t.retry}
              </button>
            ) : (
              // Micro ou photo : rien à renvoyer, on referme le message.
              <button type="button" onClick={() => setError(null)} aria-label={t.close} className="grid h-11 w-11 place-items-center rounded-full">
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
        className="shrink-0 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {photo && (
          <div className="relative mb-2 w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element -- photo locale, en data URL */}
            <img src={photo} alt={v.photoJointe} className="h-20 w-auto max-w-48 rounded-xl border border-line object-cover" />
            <button
              type="button"
              onClick={() => setPhoto(null)}
              aria-label={v.retirer}
              className="absolute -right-4 -top-2 grid h-11 w-11 place-items-center"
            >
              <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-deep text-white">
                <X aria-hidden="true" className="h-4 w-4" />
              </span>
            </button>
          </div>
        )}
        {/* L'anneau de focus entoure la zone entière ; sur le champ seul, il
            touchait le bouton et la mention. */}
        <div className="flex items-end gap-1 rounded-[1.75rem] border border-line-strong bg-paper p-1 focus-within:border-ink focus-within:outline-1 focus-within:outline-ink">
          {agent && micro.etat === "repos" && (
            <>
              <button type="button" onClick={() => photoRef.current?.click()} aria-label={v.photo} className={BOUTON_CHAMP}>
                <ImagePlus aria-hidden="true" className="h-5 w-5" />
              </button>
              {/* Sur téléphone, le système propose lui-même l'appareil photo ou la galerie. */}
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void joindre(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          {micro.etat === "repos" ? (
            /* 16 px partout : en dessous, iOS zoome sur la page à la saisie. */
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={(e) => {
                const image = agent && [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
                if (!image) return;
                e.preventDefault();
                void joindre(image);
              }}
              onKeyDown={(e) => {
                // isComposing : Entrée valide aussi un mot dicté ou accentué.
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                ask(draft);
              }}
              enterKeyHint="send"
              maxLength={maxChars}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              style={{ outline: "none" }}
              className={`max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 pr-2 text-base leading-6 text-ink placeholder:text-ink-soft ${agent ? "pl-1" : "pl-4"}`}
            />
          ) : (
            <>
              <button
                type="button"
                onClick={micro.annuler}
                disabled={micro.etat === "transcription"}
                aria-label={v.annuler}
                className={BOUTON_CHAMP}
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
              <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-1 text-base text-ink">
                {micro.etat === "ecoute" && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-err motion-reduce:animate-none" />}
                <span role="status" className="min-w-0 flex-1 truncate">{micro.etat === "ecoute" ? v.ecoute : v.transcription}</span>
                {micro.etat === "ecoute" && (
                  <span aria-hidden="true" className="tabular-nums text-ink-soft">
                    {Math.floor(micro.secondes / 60)}:{String(micro.secondes % 60).padStart(2, "0")}
                  </span>
                )}
              </div>
            </>
          )}
          {/* Un seul bouton, comme dans WhatsApp : micro quand le champ est vide,
              envoi sinon. Le même élément du début à la fin garde le focus. */}
          <button
            type="button"
            onClick={() => {
              if (micro.etat === "ecoute") {
                lecture.deverrouiller();
                micro.envoyer();
              } else if (dicter) {
                lecture.taire();
                setError(null);
                void micro.demarrer();
              } else void ask(draft);
            }}
            disabled={streaming || micro.etat === "transcription" || (micro.etat === "repos" && !dicter && !draft.trim() && !photo)}
            aria-label={micro.etat === "ecoute" ? v.envoyerVoix : dicter ? v.parler : t.send}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-ink disabled:bg-line disabled:text-ink-soft"
          >
            {micro.etat === "transcription" ? (
              <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
            ) : dicter ? (
              <Mic aria-hidden="true" className="h-5 w-5" />
            ) : (
              <ArrowUp aria-hidden="true" className="h-5 w-5" />
            )}
          </button>
        </div>
        <p className="chat-extra mt-2 text-center text-[13px] leading-5 text-ink-soft">
          {t.disclaimer}{" "}
          <Link
            href={agent ? "/admin/support" : locale === "en" ? "/en/contact" : "/contact"}
            onClick={naviguer}
            className="whitespace-nowrap font-medium text-ink underline underline-offset-2"
          >
            {t.human}
          </Link>
        </p>
      </form>
    </dialog>
  );
}
