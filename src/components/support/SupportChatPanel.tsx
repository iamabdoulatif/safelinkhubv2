"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Loader2, X } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { parseAssistantBlocks, tokenizeAssistantInline } from "@/lib/ai/assistant-links";
import { MAX_CHARS } from "@/lib/ai/chat-request";
import { AGENT_UI, UI, type AssistantUiLocale } from "./support-chat-ui";

/**
 * Le panneau de conversation — chargé À LA DEMANDE.
 *
 * Il est séparé du bouton parce que le composant est monté par le layout
 * RACINE : son code partirait sinon vers le portail captif, servi derrière le
 * walled-garden à des téléphones qui n'ont pas encore payé leur connexion.
 * Tant que personne n'ouvre l'assistant, rien de tout ceci n'est téléchargé.
 */
type Message = { role: "user" | "assistant"; content: string };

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
      dialog.close();
    };
  }, [open]);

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

  async function ask(question: string) {
    const trimmed = question.trim();
    if (!trimmed || streaming) return;

    const historique = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(historique);
    setDraft("");
    setError(null);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    /* Seuls les DERNIERS tours partent : la conversation entière grossirait la
       facture à chaque message, et l'assistant n'a pas besoin de plus pour
       guider. Tronqués à la limite du serveur : une longue réponse passée
       ferait refuser toutes les questions suivantes. */
    const envoi = JSON.stringify({
      messages: historique.slice(-8).map((m) => ({ ...m, content: m.content.slice(0, MAX_CHARS) })),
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
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.reply) throw new Error(payload?.error ?? t.error);
        setMessages([...historique, { role: "assistant", content: payload.reply }]);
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
      setError(err instanceof Error ? err.message : t.error);
      // La réponse vide est retirée : une bulle blanche ne dit rien.
      setMessages((prev) => prev.filter((m) => !(m.role === "assistant" && !m.content)));
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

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
        <p className="text-ink-soft">{t.intro}</p>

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
              {m.content}
            </p>
          ) : (
            <div key={i} className="w-fit max-w-full space-y-3 whitespace-pre-line rounded-2xl rounded-bl-md bg-clay px-4 py-3 text-ink">
              <AssistantText text={m.content} onNavigate={naviguer} />
              {/* Le curseur ne s'affiche que sur la bulle en cours d'écriture. */}
              {streaming && i === messages.length - 1 && (
                <span aria-hidden="true" className="inline-block h-3.5 w-1.5 animate-pulse bg-ink-soft align-middle" />
              )}
            </div>
          ),
        )}

        {agent && streaming && (
          <p className="flex w-fit items-center gap-2.5 rounded-2xl rounded-bl-md bg-clay px-4 py-2.5 text-ink-soft">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            {locale === "en" ? "Checking your account…" : "Je regarde votre compte…"}
          </p>
        )}

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-err-soft py-1.5 pl-4 pr-1.5 text-ink">
            <p className="py-1.5">{error}</p>
            <button
              type="button"
              onClick={() => {
                const last = [...messages].reverse().find((m) => m.role === "user");
                if (last) {
                  setMessages((prev) => prev.slice(0, prev.lastIndexOf(last)));
                  ask(last.content);
                }
              }}
              className={buttonClass({ variant: "outline" })}
            >
              {t.retry}
            </button>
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
        {/* L'anneau de focus entoure la zone entière ; sur le champ seul, il
            touchait le bouton et la mention. */}
        <div className="flex items-end gap-1 rounded-[1.75rem] border border-line-strong bg-paper p-1 focus-within:border-ink focus-within:outline-1 focus-within:outline-ink">
          {/* 16 px partout : en dessous, iOS zoome sur la page à la saisie. */}
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // isComposing : Entrée valide aussi un mot dicté ou accentué.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              ask(draft);
            }}
            enterKeyHint="send"
            maxLength={MAX_CHARS}
            placeholder={t.placeholder}
            aria-label={t.placeholder}
            style={{ outline: "none" }}
            className="max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-4 py-2.5 text-base leading-6 text-ink placeholder:text-ink-soft"
          />
          <button
            type="submit"
            disabled={streaming || !draft.trim()}
            aria-label={t.send}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-ink disabled:bg-line disabled:text-ink-soft"
          >
            <ArrowUp aria-hidden="true" className="h-5 w-5" />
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
