"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTr } from "@/lib/i18n/phrases/client";

/**
 * Compte administrateur du ROUTEUR, demandé quand le compte de service n'a pas
 * le droit d'agir. Ce qui est saisi ne quitte pas ce formulaire : envoyé une
 * fois à l'action, jamais enregistré, oublié dès qu'il disparaît de l'écran.
 */
export default function RouterAdminForm({
  busy,
  disabled = false,
  submitLabel,
  onSubmit,
  className = "",
}: {
  busy: boolean;
  disabled?: boolean;
  submitLabel: string;
  onSubmit: (admin: { username: string; password: string }) => void;
  className?: string;
}) {
  const tr = useTr();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ username, password });
      }}
      className={`flex flex-wrap items-end gap-2 rounded-xl bg-clay p-3 ${className}`}
    >
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">
        {tr("Compte administrateur du routeur")}
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          className="h-10 w-40 rounded-lg border border-line bg-paper px-2 text-sm font-normal text-ink"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">
        {tr("Mot de passe")}
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
          className="h-10 w-48 rounded-lg border border-line bg-paper px-2 text-sm font-normal text-ink"
        />
      </label>
      <button
        type="submit"
        disabled={busy || disabled || !username.trim()}
        className="inline-flex h-10 items-center gap-1.5 rounded-full bg-slate-deep px-4 text-sm font-semibold text-paper hover:bg-brand hover:text-slate-deep disabled:opacity-60"
      >
        {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
        {submitLabel}
      </button>
      <p className="w-full text-xs text-ink-soft">
        {tr("Utilisé pour cette seule commande, puis oublié : il n'est pas enregistré.")}
      </p>
    </form>
  );
}
