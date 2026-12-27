"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import RouterLocationPicker from "@/components/mikrotik/RouterLocationPicker";
import { checkRouterConnection, generateInstallScript } from "@/lib/mikrotik/actions";
import SerialBlockedNotice from "@/components/mikrotik/SerialBlockedNotice";
import type { MikrotikLabel } from "@/lib/mikrotik/label-parse";
import { phoneInstallScript, removableMediaNotice } from "@/lib/mikrotik/provisioning-commands";
import LabelScanButton from "../LabelScanButton";
import { champDom, envoyerPage, useFormulaireNoura } from "@/components/support/noura-ecran";
import NouraGuide from "@/components/support/NouraGuide";
import { useTr } from "@/lib/i18n/phrases/client";

/* Parcours d'installation au téléphone : le port 1 du MikroTik est sur la box,
 * le téléphone sur le Wi-Fi du MikroTik. Il atteint donc à la fois Internet et
 * le routeur. Une page web ne peut pas piloter le MikroTik elle-même (pas de
 * CORS côté RouterOS) : elle fournit un texte à coller dans WebFig. Pas dans
 * son Terminal, où un téléphone ne sait pas coller : dans un script.
 *
 * L'installation vit dans sessionStorage : on quitte cet onglet pour celui du
 * MikroTik, et un téléphone recharge volontiers l'onglet laissé derrière. Le
 * jeton de la commande n'existe qu'ici (la base n'en garde que l'empreinte). */
type Install = { routerId: string; command: string; at: number; name?: string };

// Ouvre le formulaire « New Script » : WebFig demande d'abord la connexion,
// puis y revient tout seul. Un WebFig plus ancien retombe sur sa liste.
const NEW_SCRIPT_URL = "http://192.168.88.1/webfig/#System:Scripts.Scripts.new";
const KEY = "slh:phone-setup";
// Durée du jeton d'installation (INSTALL_TOKEN_TTL_MS, module serveur).
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const STEPS = ["Préparer", "Installer", "En ligne"];

function readSaved(): Install | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Install | null;
    return saved && Date.now() - saved.at < TOKEN_TTL_MS ? saved : null;
  } catch {
    return null;
  }
}

export default function PhoneSetup() {
  const tr = useTr();
  const router = useRouter();
  const [install, setInstall] = useState<Install | null>(null);
  const [online, setOnline] = useState(false);
  const [blocked, setBlocked] = useState<{ serial: string; superadmin: boolean } | null>(null);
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
  const waitingFor = install && !online ? install.routerId : null;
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
      } else {
        setBlocked((result && "blocked" in result && result.blocked) || null);
        timer = window.setTimeout(check, 5000);
      }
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
          setError(res.error ?? tr("Impossible de préparer l'installation."));
          return;
        }
        save({ routerId: res.routerId, command: res.command, at: Date.now(), name: res.name });
      } catch {
        setError(tr("Pas d'Internet sur ce téléphone. Vérifiez la connexion, puis réessayez."));
      }
    });
  }

  const step = !install ? 1 : online ? 3 : 2;
  useFormulaireNoura(
    step === 1
      ? {
          etape: `Installation au téléphone, étape 1 sur 3 : préparer${pending ? " (envoi)" : ""}`,
          bienvenue: pending
            ? ""
            : error
              ? `Refusé : ${error}`
              : "Branchez le port 1 du MikroTik sur la box, puis allumez-le. Quel nom voulez-vous donner à ce routeur ?",
          action: pending ? undefined : { libelle: "Commencer", verbe: "commence", faire: () => envoyerPage('input[name="name"]') },
          champs: [
            champDom("name", "nom_routeur", "Nom du routeur", "obligatoire ; ensuite, bouton « Commencer »"),
            champDom("locationNeighbourhood", "quartier", "Quartier", "facultatif, ex. derrière rails, Angré 8e tranche"),
            champDom("locationCommune", "commune", "Commune ou ville", "facultatif, ex. Abobo, Cocody, Bouaké"),
            champDom("locationStreet", "rue", "Rue", "facultatif"),
          ],
        }
      : step === 2
        ? {
            etape: "Installation au téléphone, étape 2 sur 3 : installer",
            bienvenue:
              "Connectez le téléphone au Wi-Fi du MikroTik, copiez le code, puis ouvrez la page du MikroTik pour le coller. Dites-moi si vous bloquez quelque part.",
            etat: blocked
              ? "Le MikroTik répond, mais son numéro de série appartient à un autre compte : il faut le transférer."
              : "Gestes affichés : 1) Wi-Fi « MikroTik » du routeur ; 2) copier le code ; 3) ouvrir la page du MikroTik, identifiant admin ; 4) coller dans le champ Source, Apply, puis Actions et Run Script ; 5) MikroTik neuf : attendre 10 secondes, couper le courant et rebrancher. En attente du MikroTik.",
            champs: [],
          }
        : {
            etape: "Installation au téléphone, étape 3 sur 3 : en ligne",
            bienvenue: "Bravo, votre MikroTik est en ligne. Coupez le Wi-Fi du téléphone et passez en 4G. Ensuite, dites « oui, continue » pour configurer le hotspot.",
            champs: [],
            action: {
              libelle: "Configurer le hotspot",
              verbe: "continue",
              faire: () => router.push(`/admin/settings/router-setup?router=${install?.routerId}`),
            },
          },
  );
  // Le bouton d'une étape est en bas : sans ça, la suivante s'ouvre par sa fin.
  // Accolades obligatoires : scrollTo rend une promesse sur les Chrome récents.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  return (
    <div className="mt-5">
      <p className="text-sm font-medium text-ink" aria-live="polite">
        {tr("Étape {0} sur {1} : {2}", [step, STEPS.length, tr(STEPS[step - 1])])}
      </p>
      <div aria-hidden="true" className="mt-2 grid grid-cols-3 gap-1.5">
        {STEPS.map((s, i) => (
          <span key={s} className={`h-1.5 rounded-full ${i < step ? "bg-brand" : "bg-line"}`} />
        ))}
      </div>

      <NouraGuide />
      <section className="mt-4 rounded-xl border border-line bg-paper p-4 sm:p-6">
        {step === 1 && (
          <form action={create} className="space-y-4">
            <p className="text-sm leading-6 text-ink-soft">
              {tr("Branchez le ")}<B>{tr("port 1 du MikroTik")}</B>{tr(" sur un port de la box (Orange, Canalbox…), puis allumez-le.")}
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
                  ? tr("Étiquette lue : ses mots de passe s'afficheront à l'étape suivante.")
                  : tr("Facultatif : affiche ensuite le Wi-Fi et le mot de passe du routeur.")}
              </p>
            </div>
            {/* Mot de passe lu sur l'étiquette : gardé chiffré avec le routeur. */}
            {label?.password && <input type="hidden" name="factoryPassword" value={label.password} />}
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink">{tr("Nom du routeur")}</span>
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
                {tr("Ajouter la localisation (facultatif)")}
              </summary>
              <div className="mt-3">
                <RouterLocationPicker />
              </div>
            </details>
            {error && (
              <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-err">
                {tr(error)}
              </p>
            )}
            <button
              disabled={pending}
              className="btn btn-md btn-primary inline-flex w-full items-center justify-center gap-2"
            >
              {pending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              {tr("Commencer")}
            </button>
          </form>
        )}

        {step === 2 && install && (
          <>
            <ol className="space-y-5">
              <Item n={1}>
                {tr("Connectez le téléphone au Wi-Fi qui commence par ")}<B>{tr("MikroTik")}</B>{tr(". Son mot de passe est")}{" "}
                {label?.wifiKey ? (
                  <Code>{label.wifiKey}</Code>
                ) : (
                  <>{tr("« Wifi key » sur l'étiquette")}</>
                )}
                .
              </Item>
              <Item n={2}>
                <p role="note" className="mb-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
                  <strong className="font-semibold">{tr("Clé USB / carte microSD :")}</strong> {tr(removableMediaNotice(label?.model))}
                </p>
                <CopyCode text={phoneInstallScript(install.command)} />
              </Item>
              <Item n={3}>
                <a
                  href={NEW_SCRIPT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-md btn-outline flex w-full items-center justify-center gap-2"
                >
                  <ExternalLink aria-hidden="true" className="h-4 w-4" />
                  {tr("Ouvrir la page du MikroTik")}
                </a>
                <p className="mt-2">
                  {tr("Identifiant ")}<Code>{tr("admin")}</Code>{tr(", mot de passe")}{" "}
                  {label?.password ? (
                    <Code>{label.password}</Code>
                  ) : (
                    <>{tr("« Password » sur l'étiquette")}</>
                  )}
                  {tr(". S'il réclame un nouveau mot de passe, touchez ")}<B>{tr("Cancel")}</B>.
                </p>
              </Item>
              <Item n={4}>
                {tr("Tout en bas, restez appuyé dans le champ ")}<B>Source</B>{tr(" et collez. Touchez")}{" "}
                <B>{tr("Apply")}</B>{tr(", puis ")}<B>{tr("Actions")}</B>{tr(" tout en haut et ")}<B>{tr("Run Script")}</B>.
              </Item>
              <Item n={5}>
                <B>{tr("MikroTik neuf :")}</B>{tr(" attendez 10 secondes, débranchez-le du courant, puis rebranchez-le. S'il a déjà servi avec SafeLinkHub, laissez-le branché.")}
              </Item>
            </ol>
            {blocked && install ? (
              <div className="mt-6">
                <SerialBlockedNotice routerId={install.routerId} {...blocked} />
              </div>
            ) : (
              <p
                role="status"
                className="mt-6 flex items-center gap-2 rounded-lg bg-clay px-3 py-2.5 text-sm text-ink"
              >
                <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
                {tr("En attente du MikroTik… Il finit seul, en 5 minutes environ.")}
              </p>
            )}
            <Help title={tr("Le champ Source n'apparaît pas ?")}>
              {tr("Sur la page du MikroTik, touchez ")}<B>☰</B>{tr(" en haut à gauche, puis ")}<B>{tr("Advanced")}</B>,{" "}
              <B>{tr("System")}</B>, <B>{tr("Scripts")}</B>{tr(" et ")}<B>{tr("New")}</B>.
            </Help>
            <Help title={tr("Toujours rien après 5 minutes ?")}>
              {tr("Reconnectez le téléphone au Wi-Fi du MikroTik et rouvrez sa page. Dans ")}<B>{tr("System")}</B>{" "}
              {tr("puis ")}<B>{tr("Scripts")}</B>{tr(", touchez le script créé, puis ")}<B>{tr("Actions")}</B>{tr(" et ")}<B>{tr("Run Script")}</B>.
            </Help>
            <Help title={tr("Aucun Wi-Fi MikroTik n'apparaît ?")}>
              {tr("Les modèles sans Wi-Fi (RB5009, CCR, RB3011…) demandent une borne Wi-Fi branchée sur le port 2. Un routeur qui a déjà servi doit d'abord être remis en configuration d'usine, ce qui efface ses réglages.")}
            </Help>
          </>
        )}

        {step === 3 && install && (
          <>
            <p className="flex items-center gap-2 font-semibold text-ok">
              <Check aria-hidden="true" className="h-5 w-5" />
              {tr("Votre MikroTik est en ligne")}
            </p>
            <p className="mt-3 text-sm leading-6 text-ink-soft">
              <B>{tr("Coupez le Wi-Fi du téléphone et passez en 4G")}</B>{tr(" avant de continuer : la suite change le Wi-Fi du MikroTik et vous déconnecterait. SafeLinkHub met aussi RouterOS et le firmware à jour : le routeur redémarre une ou deux fois dans les minutes qui viennent.")}
            </p>
            <Link
              href={`/admin/settings/router-setup?router=${install.routerId}`}
              className="btn btn-md btn-primary mt-5 flex w-full items-center justify-center"
            >
              {tr("Configurer le hotspot")}
            </Link>
          </>
        )}
      </section>

      {step === 2 && (
        <button
          type="button"
          onClick={() => save(null)}
          className="mt-4 w-full text-center text-sm text-ink-soft underline"
        >
          {tr("Recommencer depuis le début")}
        </button>
      )}
    </div>
  );
}

function CopyCode({ text }: { text: string }) {
  const tr = useTr();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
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
            setFailed(true); // presse-papiers refusé : le code s'affiche, à copier à la main
          }
        }}
        className="btn btn-md btn-secondary flex w-full items-center justify-center gap-2"
      >
        {copied ? (
          <Check aria-hidden="true" className="h-4 w-4" />
        ) : (
          <Copy aria-hidden="true" className="h-4 w-4" />
        )}
        <span aria-live="polite">{copied ? tr("Code copié") : tr("Copier le code")}</span>
      </button>
      {failed && (
        <textarea
          readOnly
          aria-label={tr("Code à copier")}
          value={text}
          onFocus={(e) => e.target.select()}
          className="code-block mt-2 h-28 w-full rounded-lg px-3 py-2"
        />
      )}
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
  const tr = useTr();
  return (
    <details className="mt-4 text-sm leading-6 text-ink-soft">
      <summary className="cursor-pointer font-medium text-ink">{tr(title)}</summary>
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
