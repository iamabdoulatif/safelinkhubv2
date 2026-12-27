"use client";

import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Wand2 } from "lucide-react";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { setRouterAdminPassword } from "@/lib/mikrotik/winbox-credentials-actions";
import { useTr } from "@/lib/i18n/phrases/client";

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 14 caractères sans ambiguïté (ni 0/O, ni 1/l/I) : facile à recopier dans WinBox. */
function generatePassword() {
  return Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/**
 * Dernière étape de l'auto-setup : remplacer le mot de passe WinBox d'usine
 * (imprimé sur l'étiquette, donc connu de quiconque a eu le routeur en main).
 * Le changement passe par le compte de service ; le mot de passe est gardé
 * chiffré et reste consultable par le propriétaire sur la page du routeur.
 */
export default function WinboxPasswordCard({ routerId }: { routerId: string }) {
  const tr = useTr();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) return setError(tr("Les deux saisies diffèrent."));
    setBusy(true);
    setError(null);
    const res = await setRouterAdminPassword(routerId, password).catch(() => ({ error: tr("Réseau indisponible. Réessayez.") }));
    setBusy(false);
    if ("error" in res && res.error) return setError(res.error);
    setDone(true);
  }

  if (done) {
    return (
      <div className="flex gap-3 rounded-xl border border-ok/30 bg-ok-soft p-4 text-sm">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-ok" />
        <p className="text-ink">
          <span className="font-semibold">{tr("Mot de passe WinBox changé.")}</span>{tr(" Identifiant : ")}<span className="font-mono">{tr("admin")}</span>{tr(". Il est gardé chiffré : retrouvez-le dans la page du routeur, rubrique WinBox.")}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-line bg-paper p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-deep">
          <KeyRound aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-ink">{tr("Dernière étape : sécurisez WinBox")}</h3>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            {tr("Identifiant : ")}<span className="font-mono text-ink">{tr("admin")}</span>{tr(" · Mot de passe : celui de l'étiquette, à changer maintenant.")}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field id="winbox-password" label={tr("Nouveau mot de passe")} hint={tr("8 caractères au moins.")}>
          <Input
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            maxLength={64}
            required
          />
        </Field>
        <Field id="winbox-password-confirm" label={tr("Confirmez")} error={mismatch ? tr("Les deux saisies diffèrent.") : undefined}>
          <Input
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            maxLength={64}
            required
          />
        </Field>
      </div>

      {error && <p className="mt-3 text-sm text-err">{tr(error)}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || mismatch || password.length < 8}>
          {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
          {tr("Changer le mot de passe")}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            const p = generatePassword();
            setPassword(p);
            setConfirm(p);
            setVisible(true);
          }}
        >
          <Wand2 aria-hidden="true" className="h-4 w-4" />
          {tr("Générer")}
        </Button>
        <Button variant="ghost" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
          {visible ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
          {visible ? tr("Masquer") : tr("Afficher")}
        </Button>
      </div>
    </form>
  );
}
