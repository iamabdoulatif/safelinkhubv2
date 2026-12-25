"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, XCircle, type LucideIcon } from "lucide-react";

export type ActionMessage = { kind: "ok" | "warn" | "err"; text: string };

/**
 * Un outil du parc : ce qu'il fait, son bouton, puis son compte rendu, coloré
 * selon l'issue et annoncé aux lecteurs d'écran. Le détail reste replié.
 */
export function FleetActionRow({
  icon: Icon,
  title,
  summary,
  help,
  helpLabel,
  runLabel,
  busyLabel,
  pending,
  onRun,
  message,
}: {
  icon: LucideIcon;
  title: string;
  summary: string;
  help?: string;
  helpLabel?: string;
  runLabel: string;
  busyLabel: string;
  pending: boolean;
  onRun: () => void;
  message: ActionMessage | null;
}) {
  return (
    <li className="p-4 sm:p-5">
      <p className="flex items-center gap-2 text-sm font-semibold leading-5 text-ink">
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-deep" />
        {title}
      </p>
      <p className="mt-1 text-[13px] leading-5 text-ink-soft">{summary}</p>

      {help && helpLabel && (
        <details className="group/help mt-1">
          <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded text-[13px] font-medium text-ink-soft underline underline-offset-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            {helpLabel}
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform duration-150 group-open/help:rotate-180" />
          </summary>
          <p className="mt-1 text-[13px] leading-5 text-ink-soft">{help}</p>
        </details>
      )}

      <div className="pt-3">
        <button
          type="button"
          onClick={onRun}
          disabled={pending}
          aria-label={`${runLabel} : ${title}`}
          className="btn btn-md btn-outline w-full whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {pending ? busyLabel : runLabel}
        </button>
      </div>

      <div role="status" aria-live="polite">
        {message && <ActionFeedback message={message} />}
      </div>
    </li>
  );
}

const FEEDBACK = {
  ok: { Icon: CheckCircle2, cls: "bg-ok-soft text-ok" },
  warn: { Icon: AlertTriangle, cls: "bg-warn-soft text-warn" },
  err: { Icon: XCircle, cls: "bg-err-soft text-err" },
} as const;

export function ActionFeedback({ message }: { message: ActionMessage }) {
  const { Icon, cls } = FEEDBACK[message.kind];
  return (
    <p className={`mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-[13px] leading-5 ${cls}`}>
      <Icon aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{message.text}</span>
    </p>
  );
}
