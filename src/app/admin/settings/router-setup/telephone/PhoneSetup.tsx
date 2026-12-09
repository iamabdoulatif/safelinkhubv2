"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import RouterLocationPicker from "@/components/mikrotik/RouterLocationPicker";
import { checkRouterConnection, generateInstallScript } from "@/lib/mikrotik/actions";
import type { MikrotikLabel } from "@/lib/mikrotik/label-parse";
import { DEVICE_MODE_UNLOCK_COMMAND } from "@/lib/mikrotik/provisioning-commands";
import LabelScanButton from "../LabelScanButton";

/* Parcours d'installation au téléphone : le port 1 du MikroTik est sur la box,
 * le téléphone sur le Wi-Fi du MikroTik. Il atteint donc à la fois Internet et
 * le routeur. Une page web ne peut pas piloter le MikroTik elle-même (pas de
 * CORS côté RouterOS) : elle fournit les deux commandes à coller dans WebFig.
 *
 * L'étape vit dans sessionStorage : on quitte cet onglet pour celui du
 * MikroTik, et un téléphone recharge volontiers l'onglet laissé derrière. Le
 * jeton de la commande n'existe qu'ici (la base n'en garde que l'empreinte). */
type Install = { routerId: string; command: string; at: number; unlocked: boolean };

const KEY = "slh:phone-setup";
// Durée du jeton d'installation (INSTALL_TOKEN_TTL_MS, module serveur).
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const STEPS = ["Préparer", "Débloquer", "Relier", "En ligne"];

function readSaved(): Install | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Install | null;
    return saved && Date.now() - saved.at < TOKEN_TTL_MS ? saved : null;
  } catch {
    return null;
  }
}

export default function PhoneSetup() {
  const [install, setInstall] = useState<Install | null>(null);
  const [online, setOnline] = useState(false);
  const [name, setName] = useState("");
  const [label, setLabel] = useState<MikrotikLabel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reprise ponctuelle au montage ; un init paresseux casserait l'hydratation
    setInstall(readSaved());
  }, []);

  function save(next: Install | null) {
    setInstall(next);
    try {
      if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
      else sessionStorage.removeItem(KEY);
    } catch {
      /* stockage refusé : le parcours marche tant que l'onglet reste ouvert */
    }
  }

  // Attend le routeur. Une vérification à la fois (elle peut durer 15 s), et un
  // échec réseau ne compte pas : le téléphone change de Wi-Fi pendant ce temps.
  const waitingFor = install?.unlocked && !online ? install.routerId : null;
  useEffect(() => {
    if (!waitingFor) return;
    let timer: number;
    let stopped = false;
    const check = async () => {
      const result = await checkRouterConnection(waitingFor).catch(() => null);
      if (stopped) return;
      if (result && "connected" in result && result.connected) {
        setOnline(true);
        try {
          sessionStorage.removeItem(KEY);
        } catch {
          /* sans conséquence */
        }
      } else timer = window.setTimeout(check, 5000);
    };
    timer = window.setTimeout(check, 5000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [waitingFor]);

  function create(formData: FormData) {
    setError(null);
    start(async () => {
      try {
        const res = await generateInstallScript(null, formData);
        if (!res.routerId || !res.command) {
          setError(res.error ?? "Impossible de préparer l'installation.");
          return;
        }
        save({ routerId: res.routerId, command: res.command, at: Date.now(), unlocked: false });
      } catch {
        setError("Pas d'Internet sur ce téléphone. Vérifiez la connexion, puis réessayez.");
      }
    });
  }

  const step = !install ? 1 : online ? 4 : install.unlocked ? 3 : 2;
  // Le bouton d'une étape est en bas : sans ça, la suivante s'ouvre par sa fin.
  // Accolades obligatoires : scrollTo rend une promesse sur les Chrome récents.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  return (
    <div className="mt-5">
      <p className="text-sm font-medium text-ink" aria-live="polite">
        Étape {step} sur {STEPS.length} : {STEPS[step - 1]}
      </p>
      <div aria-hidden="true" className="mt-2 grid grid-cols-4 gap-1.5">
        {STEPS.map((s, i) => (
          <span key={s} className={`h-1.5 rounded-full ${i < step ? "bg-brand" : "bg-line"}`} />
        ))}
      </div>

      <section className="mt-4 rounded-xl border border-line bg-paper p-4 sm:p-6">
        {step === 1 && (
          <form action={create} className="space-y-4">
            <p className="text-sm leading-6 text-ink-soft">
              Branchez le <B>port 1 du MikroTik</B> sur un port de la box (Orange, Canalbox…), puis
              allumez-le.
            </p>
            <div>
              <LabelScanButton
                onResult={(scanned) => {
                  setLabel(scanned);
                  if (scanned.model && !name) setName(scanned.model);
                }}
              />
              <p className="mt-1.5 text-xs text-ink-soft">
                {label
                  ? "Étiquette lue : ses mots de passe s'afficheront à l'étape suivante."
                  : "Facultatif : affiche ensuite le Wi-Fi et le mot de passe du routeur."}
              </p>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink">Nom du routeur</span>
              <input
                name="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="HSPT-QUARTIER"
                className="field w-full placeholder:text-ink-soft"
              />
            </label>
            <details>
              <summary className="cursor-pointer text-sm font-medium text-ink">
                Ajouter la localisation (facultatif)
              </summary>
              <div className="mt-3">
                <RouterLocationPicker />
              </div>
            </details>
            {error && (
              <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
                {error}
              </p>
            )}
            <button
              disabled={pending}
              className="btn btn-md btn-primary inline-flex w-full items-center justify-center gap-2"
            >
              {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Commencer
            </button>
          </form>
        )}

        {step === 2 && install && (
          <>
            <p className="text-sm leading-6 text-ink-soft">
              Un MikroTik neuf bloque le hotspot. Une commande et une coupure de courant suffisent à
              l&apos;ouvrir. Déjà fait sur ce routeur ? Passez à la suite.
            </p>
            <ol className="mt-4 space-y-5">
              <JoinWifi label={label} />
              <Item n={2}>
                <CopyCommand text={DEVICE_MODE_UNLOCK_COMMAND} />
              </Item>
              <PasteInTerminal label={label} />
              <Item n={4}>
                Dans les 10 minutes, <B>débranchez le MikroTik</B> du courant, attendez 5 secondes,
                puis rebranchez-le.
              </Item>
            </ol>
            <button
              type="button"
              onClick={() => save({ ...install, unlocked: true })}
              className="btn btn-md btn-primary mt-6 w-full"
            >
              Débloqué, passer à la suite
            </button>
            <Help title="Aucun Wi-Fi MikroTik n'apparaît ?">
              Les modèles sans Wi-Fi (RB5009, CCR, RB3011…) demandent une borne Wi-Fi branchée sur le
              port 2. Un routeur qui a déjà servi doit d&apos;abord être remis en configuration
              d&apos;usine, ce qui efface ses réglages.
            </Help>
          </>
        )}

        {step === 3 && install && (
          <>
            <p className="text-sm leading-6 text-ink-soft">
              Attendez que le MikroTik ait redémarré (environ 2 minutes).
            </p>
            <ol className="mt-4 space-y-5">
              <JoinWifi label={label} />
              <Item n={2}>
                <CopyCommand text={install.command} />
              </Item>
              <PasteInTerminal label={label} />
              <Item n={4}>
                Revenez sur cette page. Le MikroTik redémarre une dernière fois, puis passe en ligne.
              </Item>
            </ol>
            <p
              role="status"
              className="mt-6 flex items-center gap-2 rounded-lg bg-clay px-3 py-2.5 text-sm text-ink"
            >
              <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
              En attente du MikroTik…
            </p>
            <Help title="Le MikroTik affiche « device-mode » ?">
              Il n&apos;est pas encore débloqué.{" "}
              <button
                type="button"
                onClick={() => save({ ...install, unlocked: false })}
                className="font-semibold text-ink underline"
              >
                Refaire le déblocage
              </button>
            </Help>
            <Help title="Impossible de coller dans le Terminal ?">
              Sur la page du MikroTik, ouvrez <B>System</B> puis <B>Scripts</B>. Créez un script,
              collez la commande dans <B>Source</B>, validez, puis touchez <B>Run Script</B>.
            </Help>
          </>
        )}

        {step === 4 && install && (
          <>
            <p className="flex items-center gap-2 font-semibold text-ok">
              <Check aria-hidden="true" className="h-5 w-5" />
              Votre MikroTik est en ligne
            </p>
            <p className="mt-3 text-sm leading-6 text-ink-soft">
              <B>Coupez le Wi-Fi du téléphone et passez en 4G</B> avant de continuer : la suite change
              le Wi-Fi du MikroTik et vous déconnecterait.
            </p>
            <Link
              href={`/admin/settings/router-setup?router=${install.routerId}`}
              className="btn btn-md btn-primary mt-5 flex w-full items-center justify-center"
            >
              Configurer le hotspot
            </Link>
          </>
        )}
      </section>

      {(step === 2 || step === 3) && (
        <button
          type="button"
          onClick={() => save(null)}
          className="mt-4 w-full text-center text-sm text-ink-soft underline"
        >
          Recommencer depuis le début
        </button>
      )}
    </div>
  );
}

function JoinWifi({ label }: { label: MikrotikLabel | null }) {
  return (
    <Item n={1}>
      Connectez le téléphone au Wi-Fi qui commence par <B>MikroTik</B>. Son mot de passe est{" "}
      {label?.wifiKey ? (
        <Code>{label.wifiKey}</Code>
      ) : (
        <>«&nbsp;Wifi&nbsp;key&nbsp;» sur l&apos;étiquette</>
      )}
      .
    </Item>
  );
}

function PasteInTerminal({ label }: { label: MikrotikLabel | null }) {
  return (
    <Item n={3}>
      <a
        href="http://192.168.88.1"
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-md btn-outline flex w-full items-center justify-center gap-2"
      >
        <ExternalLink aria-hidden="true" className="h-4 w-4" />
        Ouvrir la page du MikroTik
      </a>
      <p className="mt-2">
        Identifiant <Code>admin</Code>, mot de passe{" "}
        {label?.password ? (
          <Code>{label.password}</Code>
        ) : (
          <>«&nbsp;Password&nbsp;» sur l&apos;étiquette</>
        )}
        . Touchez <B>Terminal</B> en haut à droite, collez la commande et validez.
      </p>
    </Item>
  );
}

function CopyCommand({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 3000);
          } catch {
            /* presse-papiers refusé : le texte reste sélectionnable ci-dessous */
          }
        }}
        className="btn btn-md btn-secondary flex w-full items-center justify-center gap-2"
      >
        {copied ? (
          <Check aria-hidden="true" className="h-4 w-4" />
        ) : (
          <Copy aria-hidden="true" className="h-4 w-4" />
        )}
        <span aria-live="polite">{copied ? "Commande copiée" : "Copier la commande"}</span>
      </button>
      <pre className="code-block mt-2 max-h-28 overflow-y-auto rounded-lg px-3 py-2">{text}</pre>
    </>
  );
}

function Item({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-clay text-xs font-semibold text-ink">
        {n}
      </span>
      <div className="min-w-0 flex-1 text-sm leading-6 text-ink-soft">{children}</div>
    </li>
  );
}

function Help({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="mt-4 text-sm leading-6 text-ink-soft">
      <summary className="cursor-pointer font-medium text-ink">{title}</summary>
      <div className="mt-1.5">{children}</div>
    </details>
  );
}

function B({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="select-all rounded bg-clay px-1 font-mono text-ink">{children}</code>;
}
