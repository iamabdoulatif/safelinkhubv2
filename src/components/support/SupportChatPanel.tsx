"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUp, AudioLines, Camera, GripVertical, Hand, FileText, Paperclip, Languages, Loader2, Maximize2, Mic, Minus, Square, SwitchCamera, Volume2, X } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { parseAssistantBlocks, tokenizeAssistantInline } from "@/lib/ai/assistant-links";
import type { AgentCard, ShowCard } from "@/lib/ai/agent-card";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";
import type { PretVoix } from "./AgentCards";
import type { Ton } from "@/lib/ai/ton";
import { AGENT_MAX_CHARS, MAX_CHARS } from "@/lib/ai/chat-request";
import { accord, annonceCorrectif, annoncer, contient, etapeAgent, LENTES, malEntendu, ordreArret, ordreCoupant, ordreRedemarrage, ordreVue, phraseAccord, sePresenter, verbeDe, VOIX_UI } from "./agent-ui";
import { autreCote, etirer, etirerAuClavier, pousser, reprendreTaille, tailleDOffice, tirer } from "./deplacer";
import { choisirMainsLibres, choisirReduite, decrireFormulaire, deverrouiller, formulaireOuvert, reduireIci, remplirCases, useEtapeOuverte, useEveillee, useMainsLibres, useReduite } from "./noura-ecran";
import { cesserDeMontrer, decrireEcran, montrerBouton } from "./montrer";
import { reduirePhoto } from "./photo";
import { AGENT_UI, NOURA, UI, type AssistantUiLocale } from "./support-chat-ui";
import { useGestes } from "./use-gestes";
import { useVue } from "./use-vue";
import { INTERRUPTIBLE, useLecture, useMicro, type Reste } from "./use-voix";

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
type DocumentLu = { nom: string; texte: string; coupe?: boolean };
type Message = {
  role: "user" | "assistant";
  content: string;
  /** Question : photo jointe (data URL), et posée à la voix (la réponse est alors lue). */
  image?: string;
  /** L'image vient de la caméra en direct, pas d'une photo choisie. */
  vue?: boolean;
  vocal?: boolean;
  /** Document joint, déjà lu par le serveur : seul son texte repart. */
  document?: DocumentLu;
  /** Posée par la page après un correctif, pas par l'utilisateur. */
  auto?: boolean;
  /** Réponse de l'agent : accès à afficher, correctif à appliquer. */
  cartes?: AgentCard[];
  /** L'émotion de la réponse, pour la voix. */
  ton?: Ton;
  /** Noura prend la parole d'elle-même : à l'ouverture, ou quand l'étape change. */
  annonce?: boolean;
};
type LigneAgent = { etape?: string; routeur?: string; reply?: string; ton?: Ton; cartes?: AgentCard[]; error?: string };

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

/** Trois points : elle réfléchit, ou elle écrit. Le texte à côté le dit aux lecteurs d'écran. */
function Points() {
  return (
    <span aria-hidden="true" className="chat-points">
      <span />
      <span />
      <span />
    </span>
  );
}

const BOUTON_CHAMP = "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink disabled:opacity-40";

/* Téléphone, debout ou couché : la conversation prend tout l'écran, sauf pendant
   l'auto-setup (.avec-noura), où il faut voir les cases se remplir. */
const PLEIN_ECRAN = "(max-width: 639px), (max-height: 499px)";

/** Après un correctif : le temps que le Wi-Fi ou le service relancé réponde de nouveau. */
const DELAI_VERIF_MS = 8_000;

/** Une présentation par visite : la redire à chaque page lasserait. */
function premiereFois() {
  try {
    if (sessionStorage.getItem("noura:presentee")) return false;
    sessionStorage.setItem("noura:presentee", "1");
  } catch {
    /* stockage refusé : elle se présente */
  }
  return true;
}

/** Voix du site public : sans compte, limitée par adresse. */
const ADRESSE_SITE = (quoi: "voix" | "parole") => `/api/chat/${quoi}`;

export default function SupportChatPanel({
  open,
  locale,
  agent = false,
  parcours = false,
  onClose,
}: {
  open: boolean;
  locale: AssistantUiLocale;
  /** Espace client : l'agent connecté au compte, au lieu de l'assistant public. */
  agent?: boolean;
  /** Auto-setup : elle accompagne la page, réduite tant qu'on ne l'agrandit pas. */
  parcours?: boolean;
  onClose: () => void;
}) {
  const t = agent ? AGENT_UI[locale] : UI[locale];

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [etape, setEtape] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [document_, setDocument] = useState<DocumentLu | null>(null);
  /** Nom du document en cours de lecture. */
  const [lit, setLit] = useState<string | null>(null);
  const v = VOIX_UI[locale];
  const maxChars = agent ? AGENT_MAX_CHARS : MAX_CHARS;
  const lecture = useLecture(locale, agent ? undefined : ADRESSE_SITE);
  const { taire } = lecture;
  /** La vérification à lancer après un correctif : toute autre question l'annule. */
  const [aVerifier, setAVerifier] = useState<{ question: string; vocal: boolean } | null>(null);
  const mainsLibres = useMainsLibres();
  const etapeOuverte = useEtapeOuverte();
  const mini = (useReduite() ?? parcours) && agent;
  const eveillee = useEveillee();
  const [gestes, setGestes] = useState(false);
  const vue = useVue(() => setError(v.vueCoupee));
  const { fermer: fermerVue } = vue;
  /** Phrases mal entendues de suite : elle fait répéter deux fois, puis se met en pause au lieu d'insister. */
  const vides = useRef(0);
  /** Ce qu'elle disait quand on lui a coupé la parole. */
  const coupee = useRef<Reste | null>(null);
  /** Coupée pour rien : après deux fois, la pièce est trop bruyante, elle finit ses phrases. */
  const fausses = useRef(0);
  /** On a pris congé : elle ne parle plus d'elle-même jusqu'à la prochaine ouverture. */
  const conge = useRef(false);
  const micro = useMicro(
    locale,
    (texte) => {
      const coupe = coupee.current;
      coupee.current = null;
      const ordre = coupe && ordreCoupant(texte);
      if (!ordre) {
        // Un bruit, ou sa propre voix revenue par le micro : elle reprend où elle en était.
        if (coupe && (malEntendu(texte) || contient(coupe.tout, texte))) return reprendre(coupe);
        if (malEntendu(texte)) return faireRepeter();
      }
      vides.current = 0;
      fausses.current = 0;
      void ask(texte, { vocal: true, coupant: Boolean(coupe) });
    },
    (raison, message) => {
      if (raison === "personne") return;
      const coupe = coupee.current;
      coupee.current = null;
      if (raison === "vide" && coupe) return reprendre(coupe);
      if (raison === "vide" && libre) return faireRepeter();
      if (raison === "refus") choisirMainsLibres(false);
      setError(message);
    },
    (niveau) => dialogRef.current?.style.setProperty("--niveau", String(Math.min(1, niveau * 8))),
    agent ? undefined : ADRESSE_SITE,
    () => {
      coupee.current = lecture.interrompre();
    },
  );
  const { finir } = micro;
  /** Conversation à voix haute : Noura parle, puis le micro se rouvre tout seul. */
  const libre = mainsLibres && eveillee && micro.disponible;
  const photoRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const filRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  /* Lu au bout d'une lecture ou d'une réponse, bien après le rendu qui les a lancées. */
  const actuel = useRef({ open, libre, streaming, draft, tours: 0 });
  useEffect(() => {
    actuel.current = { open, libre, streaming, draft, tours: messages.length };
  });

  function ecouter() {
    const a = actuel.current;
    if (a.open && a.libre && !a.streaming && !a.draft && !document.hidden) void micro.demarrer(true);
  }
  async function dire(texte: string, cle: number, ton?: Ton) {
    if (!actuel.current.open) return;
    if (actuel.current.libre && fausses.current < 2) void micro.veiller();
    if (await lecture.lire(texte, cle, ton)) ecouter();
    else micro.finirVeille();
  }
  function reprendre({ texte, cle, ton }: Reste) {
    fausses.current++;
    void dire(texte, cle, ton);
  }
  function faireRepeter() {
    const texte = v.repeter[vides.current++];
    if (!texte || !libre) return setError(texte ?? v.pauseAide);
    // Un accord attendu ne vaut que pour la dernière phrase du fil : elle reste la dernière.
    const cle = actuel.current.tours;
    if (!verbeAttendu()) setMessages((prev) => [...prev, { role: "assistant", content: texte, annonce: true }]);
    void dire(texte, cle);
  }

  /* Noura engage la conversation : à l'ouverture, puis à chaque nouvelle étape
     de la page. Sans rien de neuf à dire, elle écoute. */
  const etapeDite = useRef<string | null>(null);
  const engager = useRef<(perime: () => boolean, ouverture: boolean) => Promise<void>>(async () => {});
  const dejaOuverte = useRef(false);
  useEffect(() => {
    engager.current = async (perime, ouverture) => {
      const premiere = actuel.current.tours === 0;
      if (ouverture) conge.current = false;
      // Site public : son accueil est déjà écrit en haut du fil, il reste à le dire.
      if (!agent) {
        await Promise.resolve(); // laisse se périmer un effet rejoué
        if (perime() || !actuel.current.libre) return;
        return premiere ? dire(t.intro, -2) : ecouter();
      }
      const ecran = formulaireOuvert();
      let texte = "";
      if (ecran && etapeDite.current !== ecran.etape) {
        etapeDite.current = ecran.etape;
        texte = premiere ? `${v.salut} ${ecran.bienvenue}` : ecran.bienvenue;
      } else if (premiere) {
        texte = await fetch(`/api/admin/agent?langue=${locale}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((r) => {
            compagnie.current = r?.relances;
            return r;
          })
          .then((r) => (r?.texte ? (premiereFois() ? sePresenter(r.texte, v.presentation) : r.texte) : t.intro))
          .catch(() => t.intro);
      }
      // Fermée, ou l'utilisateur a parlé le premier.
      if (perime() || (premiere && actuel.current.tours > 0)) return;
      // Entre deux étapes, la page n'a un instant plus de formulaire : rien à dire, rien à couper.
      if (!texte) return ouverture ? ecouter() : undefined;
      const cle = actuel.current.tours;
      setMessages((prev) => [...prev, { role: "assistant", content: texte, annonce: true }]);
      if (actuel.current.streaming || !actuel.current.libre || conge.current) return;
      finir(false);
      await dire(texte, cle);
    };
  });
  useEffect(() => {
    const ouverture = open && !dejaOuverte.current;
    dejaOuverte.current = open;
    if (!open) return;
    let perime = false;
    void engager.current(() => perime, ouverture);
    return () => {
      perime = true;
    };
  }, [open, etapeOuverte]);

  // Onglet quitté : ni micro ni caméra ne restent ouverts derrière.
  useEffect(() => {
    const quitter = () => {
      if (!document.hidden) return;
      finir(false);
      fermerVue();
    };
    document.addEventListener("visibilitychange", quitter);
    return () => document.removeEventListener("visibilitychange", quitter);
  }, [finir, fermerVue]);
  // Fermée ou réduite, l'aperçu n'est plus à l'écran : la caméra s'éteint aussi.
  useEffect(() => {
    if (!open || mini) fermerVue();
  }, [open, mini, fermerVue]);

  // L'appelant recrée onClose à chaque rendu : par une ref, l'ouverture ne se rejoue pas.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  /* Plein écran, la conversation est MODALE : fond inerte, focus tenu, et le
     geste « retour » d'Android la ferme. En volet flottant (tablette,
     ordinateur, auto-setup partout), elle ne l'est pas : on suit une étape dans
     la page tout en lisant la réponse. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const plein = window.matchMedia(PLEIN_ECRAN).matches && !mini && !(agent && document.querySelector(".avec-noura"));
    dialog.toggleAttribute("data-volet", !plein);
    const racine = document.documentElement;
    const defilement = racine.style.overflow;
    if (plein) {
      // Pas de focus dans le champ : le clavier masquerait les suggestions.
      dialog.showModal();
      racine.style.overflow = "hidden";
    } else if (mini) {
      // Elle s'installe à côté du travail en cours : le focus reste où il était.
      const avant = document.activeElement;
      dialog.show();
      (document.activeElement as HTMLElement | null)?.blur();
      if (avant instanceof HTMLElement && !dialog.contains(avant)) avant.focus({ preventScroll: true });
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
  }, [open, agent, mini]);
  // À part : agrandir ou réduire ne lui coupe pas la parole.
  useEffect(() => {
    if (!open) return;
    return () => {
      taire();
      finir(false);
      setGestes(false);
    };
  }, [open, taire, finir]);
  useEffect(() => {
    if (agent) reprendreTaille();
  }, [agent]);

  /* La dernière question en haut du fil : une longue réponse se lit depuis son
     début. On fait défiler le fil lui-même ; scrollIntoView bougeait la page. */
  const caler = useCallback(() => {
    const fil = filRef.current;
    const questions = fil?.querySelectorAll<HTMLElement>("[data-question], [data-annonce]");
    const derniere = questions?.[questions.length - 1];
    if (fil) fil.scrollTop = derniere ? derniere.offsetTop - 16 : 0;
  }, []);
  useEffect(caler, [caler, messages, streaming, error, mini]);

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

  async function joindre(fichier?: File | null) {
    if (!fichier) return;
    setError(null);
    // Un seul fichier par question : le nouveau remplace l'ancien.
    setPhoto(null);
    setDocument(null);
    if (!fichier.type.startsWith("image/")) return lireDocument(fichier);
    try {
      setPhoto(await reduirePhoto(fichier));
      inputRef.current?.focus();
    } catch {
      setError(v.photoIllisible);
    }
  }
  async function lireDocument(fichier: File) {
    setLit(fichier.name);
    try {
      const form = new FormData();
      form.append("document", fichier);
      const reponse = await fetch("/api/admin/agent/document", { method: "POST", body: form });
      const lu = (await reponse.json().catch(() => null)) as (DocumentLu & { error?: string }) | null;
      if (!reponse.ok || !lu?.texte) return setError(lu?.error ?? v.docIllisible);
      setDocument({ nom: lu.nom, texte: lu.texte, coupe: lu.coupe });
      inputRef.current?.focus();
    } catch {
      setError(v.docIllisible);
    } finally {
      setLit(null);
    }
  }

  /* Correctifs affichés et pas encore appliqués, chacun avec ce que fait son bouton. */
  const correctifs = useRef(new Map<AgentCard, NonNullable<Parameters<PretVoix>[1]>>());
  /** Un ordre donné à la voix attend que sa carte soit à l'écran pour appuyer à la place de l'utilisateur. */
  const attendue = useRef<{ carte: AgentCard; prete: (appliquer: NonNullable<Parameters<PretVoix>[1]>) => void } | null>(null);
  const inscrire = useCallback<PretVoix>((carte, appliquer) => {
    if (appliquer && attendue.current?.carte === carte) attendue.current.prete(appliquer);
    if (appliquer) correctifs.current.set(carte, appliquer);
    else correctifs.current.delete(carte);
  }, []);

  const aVerifierRef = useRef(false);
  const verifier = (carte: AgentCard) => {
    if (carte.type !== "correctif") return;
    aVerifierRef.current = true;
    finir(false);
    setAVerifier({ question: v.demandeVerif(ROUTER_FIXES[carte.correctif].label, carte.routeur), vocal: libre });
  };
  const verifierPret = useRef<() => void>(() => {});
  useEffect(() => {
    verifierPret.current = () => aVerifier && void ask(aVerifier.question, { vocal: aVerifier.vocal, auto: true });
  });
  // Le temps que le service relancé réponde, sans couper ni Noura ni l'utilisateur.
  const calme = open && !streaming && !draft && !photo && !document_ && !lit && lecture.cle === null && micro.etat === "repos";
  useEffect(() => {
    if (!aVerifier || !calme) return;
    const id = setTimeout(() => verifierPret.current(), DELAI_VERIF_MS);
    return () => clearTimeout(id);
  }, [aVerifier, calme]);

  /* L'utilisateur se tait : deux relances, puis elle attend. Jamais pendant une
     étape de l'auto-setup ni devant un correctif à accepter : l'accord ne vaut
     que pour la dernière phrase annoncée. */
  const relances = useRef(0);
  /** Celles que le serveur a choisies pour cette personne, à la place des habituelles. */
  const compagnie = useRef<readonly string[] | undefined>(undefined);
  const relancer = useRef<() => void>(() => {});
  useEffect(() => {
    relancer.current = () => {
      const texte = (compagnie.current ?? t.relances)[relances.current];
      if (!texte || document.hidden || formulaireOuvert() || correctifs.current.size > 0) return;
      relances.current++;
      const cle = messages.length;
      setMessages((prev) => [...prev, { role: "assistant", content: texte, annonce: true }]);
      void dire(texte, cle);
    };
  });
  useEffect(() => {
    if (!libre || !calme || (agent && messages.length === 0)) return;
    const id = setTimeout(() => relancer.current(), 9_000);
    return () => clearTimeout(id);
  }, [libre, calme, agent, messages.length]);

  /** Entoure le bouton ; introuvable, elle le dit. */
  const montrer = useCallback(({ bouton, page }: ShowCard) => {
    void montrerBouton(bouton, reduireIci, page).then((vu) => {
      if (!vu) setMessages((prev) => [...prev, { role: "assistant", content: v.introuvable(bouton, Boolean(page)), annonce: true }]);
    });
  }, [v]);
  useEffect(() => cesserDeMontrer, []);

  /**
   * « Oui, applique », « oui, lance » : le geste que cet accord déclenche, ou
   * null si la phrase est une question ordinaire. L'accord ne vaut que pour ce
   * que Noura vient d'annoncer, à l'instant ; sinon elle l'annonce d'abord.
   */
  function gesteDemande(texte: string, fil: Message[], coupant = false): { encours?: string; arme?: boolean; faire: () => string | void | Promise<string> } | null {
    const dernier = fil.at(-1);
    // Dit par-dessus sa voix : l'annonce n'a pas été entendue en entier, elle la refait.
    const dit = !coupant && dernier?.role === "assistant" ? dernier.content : "";
    const carte = fil.flatMap((m) => m.cartes ?? []).findLast((c) => correctifs.current.has(c));
    const appliquer = carte && correctifs.current.get(carte);
    if (carte?.type === "correctif" && appliquer && accord(texte, verbeDe(carte.correctif), carte.routeur)) {
      const annonce = annonceCorrectif(locale, carte);
      if (!dit.includes(annonce)) return { faire: () => annonce };
      return {
        arme: true,
        ...(carte.correctif === "redemarrage" ? { encours: `${v.redemarre} · ${carte.routeur}` } : {}),
        async faire() {
          const bilan = await appliquer();
          if (!bilan) return v.aConfirmer;
          const { error, summary, needsReboot } = bilan;
          return error ?? [summary ?? v.applique_fait, needsReboot && v.redemarrer, aVerifierRef.current ? v.verifie : v.verifier].filter(Boolean).join(" ");
        },
      };
    }
    const action = formulaireOuvert()?.action;
    if (!action || !accord(texte, action.verbe)) return null;
    const { bloque, effet, libelle, verbe, faire } = action;
    if (bloque) return { faire: () => bloque };
    const annonce = contient(dit, phraseAccord(locale, verbe)) && (!effet || contient(dit, effet));
    return { arme: annonce, faire: annonce ? faire : () => annoncer(locale, `${libelle}. ${effet ?? ""}`.trim(), verbe) };
  }

  /** « Stop » : silence tout de suite, elle écoute encore un instant. « Arrêtons là » : elle prend congé, micro fermé. */
  function sArreter(ordre: "silence" | "fin", question: string, fil: Message[], vocal?: boolean) {
    taire();
    finir(false);
    setDraft("");
    setError(null);
    // Ni relance ni « pouvez-vous répéter ? » après un ordre de se taire.
    relances.current = vides.current = Infinity;
    setMessages([...fil, { role: "user", content: question, vocal }, { role: "assistant", content: ordre === "fin" ? v.adieu : v.silence }]);
    if (ordre === "silence") return ecouter();
    conge.current = true;
    if (vocal || libre) void lecture.lire(v.adieu, fil.length + 1, "joie");
  }

  /** « Regarde ça », « ferme la caméra » : la page le fait elle-même, sans appel payant. */
  async function regler(ordre: "ouvrir" | "fermer", question: string, fil: Message[], vocal?: boolean) {
    const voix = vocal || libre;
    taire();
    finir(false);
    setDraft("");
    setError(null);
    setMessages([...fil, { role: "user", content: question, vocal }]);
    setGestes(false);
    if (ordre === "fermer") fermerVue();
    const texte = ordre === "fermer" ? v.vueFermee : (await vue.ouvrir()) ? v.vueOuverte : v.vueRefus;
    if (!actuel.current.open) return;
    setMessages([...fil, { role: "user", content: question, vocal }, { role: "assistant", content: texte }]);
    if (voix) void dire(texte, fil.length + 1);
  }

  async function ask(question: string, { vocal, image: jointe = photo ?? undefined, vue: deCamera, document = document_ ?? undefined, fil = messages, auto, coupant }: { vocal?: boolean; image?: string; vue?: boolean; document?: DocumentLu; fil?: Message[]; auto?: boolean; coupant?: boolean } = {}) {
    const trimmed = question.trim() || (jointe ? v.photoSeule : document ? v.docSeul : "");
    if (!trimmed || streaming || lit) return;
    aVerifierRef.current = false;
    relances.current = 0;
    setAVerifier(null);
    cesserDeMontrer();
    const ordre = jointe || document || auto ? null : coupant ? ordreCoupant(trimmed) : ordreArret(trimmed);
    if (ordre) return sArreter(ordre, trimmed, fil, vocal);
    conge.current = false;
    const ordreCamera = agent && !jointe && !document && !auto ? ordreVue(trimmed) : null;
    // Déjà ouverte, « regarde ça » est la question elle-même.
    if (ordreCamera && !(ordreCamera === "ouvrir" && vue.flux)) return void regler(ordreCamera, trimmed, fil, vocal);
    const geste = agent && !jointe && !document && !auto ? gesteDemande(trimmed, fil, coupant) : null;

    // Caméra ouverte : la question part avec ce qu'elle montre à cet instant.
    const vu = agent && !jointe && !document && !auto && !geste ? vue.prendre() : undefined;
    const image = jointe ?? vu;
    const historique: Message[] = [...fil, { role: "user", content: trimmed, image, vue: deCamera || Boolean(vu), document, vocal, auto }];
    setMessages(historique);
    setDraft("");
    setPhoto(null);
    setDocument(null);
    setError(null);
    setEtape(geste?.encours ?? etapeAgent(locale));
    setStreaming(true);
    taire();
    finir(false);
    const voix = vocal || libre;

    const controller = new AbortController();
    abortRef.current = controller;

    /* Seuls les DERNIERS tours partent : la conversation entière grossirait la
       facture à chaque message, et l'assistant n'a pas besoin de plus pour
       guider. Tronqués à la limite du serveur : une longue réponse passée
       ferait refuser toutes les questions suivantes. Une seule photo part, la
       plus récente. */
    const derniers = historique.slice(-8);
    const avecPhoto = derniers.findLast((m) => m.image);
    const avecDocument = derniers.findLast((m) => m.document);
    const envoi = JSON.stringify({
      messages: derniers.map((m) => ({
        role: m.role,
        content: m.content.slice(0, maxChars),
        ...(m === avecPhoto ? { image: m.image } : {}),
        ...(m === avecDocument ? { document: { nom: m.document?.nom, texte: m.document?.texte } } : {}),
      })),
      locale,
      ...(agent ? { vocal: voix, vue: historique.at(-1)?.vue, ecran: decrireEcran(), formulaire: decrireFormulaire((verbe) => phraseAccord(locale, verbe)) } : {}),
    });

    try {
      if (geste) {
        const annonce = voix && geste.encours ? lecture.lire(`${geste.encours.replace(" · ", ", ")}.`, -1) : true;
        const reply = await geste.faire();
        // Rien à dire : la page change d'étape, et Noura annonce la suivante.
        if (!reply) return;
        const cle = actuel.current.tours;
        setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
        if (voix)
          void (async () => {
            // Une vérification suit : on ne rouvre pas le micro entre les deux.
            if (await annonce) await (aVerifierRef.current ? lecture.lire(reply, cle) : dire(reply, cle));
          })();
        return;
      }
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
        let annonce: Promise<boolean> | undefined;
        for (;;) {
          const { done, value } = await reader.read();
          tampon += decoder.decode(value, { stream: !done });
          const lignes = tampon.split("\n");
          tampon = lignes.pop() ?? "";
          for (const ligne of lignes) {
            fin = JSON.parse(ligne) as LigneAgent;
            if (!fin.etape) continue;
            const encours = etapeAgent(locale, fin.etape, fin.routeur);
            setEtape(encours);
            if (voix && !annonce && LENTES.has(fin.etape) && actuel.current.open) annonce = lecture.lire(`${encours.replace(" · ", ", ")}.`, -1);
          }
          if (done) break;
        }
        if (!fin.reply) throw new Error(fin.error ?? t.error);
        const refus: string[] = [];
        const cartes = fin.cartes?.map((c) => {
          if (c.type !== "remplissage") return c;
          const bilan = remplirCases(c.valeurs);
          refus.push(...(bilan.length ? bilan.flatMap((b) => b.erreur ?? []) : [v.plusLa]));
          return { ...c, bilan };
        });
        /* Ce que l'accord va couper est annoncé par la page, pas par le modèle : il
           pourrait l'oublier ou se tromper. */
        const propose = cartes?.findLast((c) => c.type === "correctif");
        const direct =
          vocal && !image && !document && !auto && !coupant && propose?.type === "correctif" && propose.correctif === "redemarrage" &&
          ordreRedemarrage(trimmed, propose.routeur, {
            seul: propose.seul || window.location.pathname === `/admin/router/${propose.routerId}`,
            avant: fil.findLast((m) => m.role === "user" && !m.auto)?.content,
          });
        if (direct && !controller.signal.aborted) {
          const prete = new Promise<NonNullable<Parameters<PretVoix>[1]> | null>((resolve) => {
            attendue.current = { carte: propose, prete: resolve };
            setTimeout(() => resolve(null), 10_000);
          });
          const compris = v.redemarreOrdre(propose.routeur);
          setMessages((prev) => [...prev, { role: "assistant", content: compris, cartes }]);
          setEtape(`${v.redemarre} · ${propose.routeur}`);
          const [appliquer, entendu] = await Promise.all([prete, (annonce ?? Promise.resolve(true)).then((suite) => suite && lecture.lire(compris, -1))]);
          attendue.current = null;
          if (controller.signal.aborted || !actuel.current.open) return;
          // Coupée pendant l'annonce : rien ne part, le bouton reste sous la réponse.
          if (!entendu) return setMessages((prev) => [...prev, { role: "assistant", content: v.arrete }]);
          const bilan = appliquer ? await appliquer() : null;
          const suite = bilan ? (bilan.error ?? bilan.summary ?? v.applique_fait) : annonceCorrectif(locale, propose);
          const cle = actuel.current.tours;
          setMessages((prev) => [...prev, { role: "assistant", content: suite }]);
          void dire(suite, cle);
          return;
        }
        const action = formulaireOuvert()?.action;
        const coupure = !propose && action?.effet && !action.bloque && contient(fin.reply, phraseAccord(locale, action.verbe)) ? [action.effet] : [];
        // Refusé par la page : dit et écrit à la suite, pour que Noura le sache au tour suivant.
        const reply = [fin.reply, ...refus, ...(propose ? [annonceCorrectif(locale, propose)] : coupure)].join("\n\n");
        const cle = actuel.current.tours;
        setMessages((prev) => [...prev, { role: "assistant", content: reply, cartes, ton: fin.ton }]);
        const aMontrer = cartes?.findLast((c) => c.type === "montrer" && !c.page);
        if (aMontrer?.type === "montrer") montrer(aMontrer);
        // L'annonce de lecture va à son terme ; coupée par l'utilisateur, la réponse reste écrite.
        if (voix)
          void (async () => {
            if (await (annonce ?? true)) await dire(reply, cle, fin.ton);
          })();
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
      let reply = "";
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const morceau = decoder.decode(value, { stream: true });
        reply += morceau;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + morceau };
          return next;
        });
      }
      if (voix && reply.trim()) void dire(reply, historique.length);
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

  /** Sans la voix (pouce levé, bouton de la fenêtre réduite) : vaut l'accord que Noura attend, s'il y en a un. */
  function verbeAttendu() {
    return ["applique" as const, "redemarre" as const, formulaireOuvert()?.action?.verbe].find((x) => x && gesteDemande(phraseAccord(locale, x), messages)?.arme);
  }
  function confirmer() {
    const verbe = verbeAttendu();
    if (verbe) void ask(phraseAccord(locale, verbe));
  }
  /** Une seule caméra à la fois : la vue et les gestes se remplacent. */
  async function montrerCamera() {
    setError(null);
    if (vue.flux) return fermerVue();
    setGestes(false);
    if (!(await vue.ouvrir()) && actuel.current.open) setError(v.vueRefus);
  }
  const camera = useGestes(
    gestes && open && libre,
    (geste) => {
      if (streaming) return;
      // Pendant l'annonce, le pouce ne compte pas : la coupure doit avoir été dite.
      if (geste === "pouce") return lecture.cle === null ? confirmer() : undefined;
      if (verbeAttendu()) setMessages((prev) => [...prev, { role: "assistant", content: v.arrete }]);
      taire();
      finir(false);
    },
    (raison) => {
      setGestes(false);
      setError(raison === "refus" ? v.gestesRefus : v.gestesPanne);
    },
  );

  const vide = !draft.trim() && !photo && !document_;
  const dicter = micro.disponible && micro.etat === "repos" && vide;
  const parle = lecture.cle !== null;
  const attend = streaming || micro.etat === "transcription";
  // Avant sa première phrase, elle la prépare.
  const scene = attend || (agent && messages.length === 0) ? "pense" : micro.etat === "ecoute" ? "ecoute" : parle ? "parle" : "pause";
  const SCENES = {
    pense: [micro.etat === "transcription" ? v.transcription : v.reflechit, ""],
    ecoute: [v.ecoute, v.ecouteAide],
    parle: [v.parle, libre && INTERRUPTIBLE ? v.parleAide : ""],
    pause: [v.pause, v.pauseAide],
  } as const;

  const dernier = messages.at(-1);
  const attendAccord = !streaming && dernier?.role === "assistant" && (["applique", "redemarre"] as const).some((x) => contient(dernier.content, phraseAccord(locale, x)));
  async function oublier() {
    if (!window.confirm(v.oublierSur)) return;
    taire();
    setError(null);
    const fait = await fetch("/api/admin/agent", { method: "DELETE" }).then((r) => r.ok, () => false);
    if (!fait) return setError(v.oublierRate);
    // Le fil part aussi : renvoyé avec la question suivante, il lui rendrait la mémoire.
    setMessages([{ role: "assistant", content: v.oubliee, annonce: true }]);
  }
  /** Micro : la conversation à voix haute commence, ou reprend. */
  function parler() {
    deverrouiller();
    taire();
    setError(null);
    vides.current = fausses.current = 0;
    coupee.current = null;
    void micro.demarrer(mainsLibres);
  }

  return (
    <dialog
      ref={dialogRef}
      data-mini={mini ? (attendAccord ? "accord" : "") : undefined}
      aria-label={t.title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`chat-panel flex-col overflow-hidden bg-paper text-ink open:flex ${agent ? "chat-noura" : ""}`}
    >
      {agent && (
        <button
          type="button"
          className="chat-coin"
          onPointerDown={etirer}
          onKeyDown={etirerAuClavier}
          onDoubleClick={tailleDOffice}
          aria-label={v.taille}
          title={v.taille}
        />
      )}
      <header
        onPointerDown={agent ? tirer : undefined}
        className={`flex shrink-0 items-center gap-3 border-b border-line py-1.5 pl-4 pr-1.5 ${agent ? "chat-tete" : ""}`}
      >
        {agent && (
          <button
            type="button"
            data-poignee
            onClick={autreCote}
            onKeyDown={pousser}
            aria-label={v.deplacer}
            title={v.deplacer}
            className="chat-poignee -ml-3 -mr-3 h-11 w-9 shrink-0 place-items-center rounded-full text-ink-soft hover:text-ink"
          >
            <GripVertical aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
        <img src={NOURA} alt="" width={40} height={40} draggable={false} className="h-10 w-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-5 text-ink">{t.title}</p>
          {mini ? (
            <p className="truncate text-[13px] leading-5 text-ink-soft">{camera ? v.gestesMini : libre ? SCENES[scene][0] : t.subtitle}</p>
          ) : (
            <p className="chat-extra truncate text-[13px] leading-5 text-ink-soft">{t.subtitle}</p>
          )}
        </div>
        {!mini && micro.disponible && (
          <button
            type="button"
            aria-pressed={libre}
            onClick={() => {
              choisirMainsLibres(!libre);
              setError(null);
              if (libre) {
                taire();
                finir(false);
              } else if (!streaming) {
                deverrouiller();
                void micro.demarrer(true);
              }
            }}
            aria-label={libre ? v.mainsLibresOff : v.mainsLibresOn}
            title={libre ? v.mainsLibresOff : v.mainsLibresOn}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink ${libre ? "bg-brand" : "hover:bg-clay"}`}
          >
            <AudioLines aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
        {agent && (
          <button
            type="button"
            onClick={() => choisirReduite(!mini)}
            aria-label={mini ? v.agrandir : v.reduire}
            title={mini ? v.agrandir : v.reduire}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
          >
            {mini ? <Maximize2 aria-hidden="true" className="h-5 w-5" /> : <Minus aria-hidden="true" className="h-5 w-5" />}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </header>

      {mini && (
        <div className="flex min-h-0 flex-1 items-center gap-2 py-1 pl-4 pr-1.5">
          <div className="flex max-h-full min-w-0 flex-1 flex-col gap-2">
            <p role="status" className={`min-h-0 text-sm leading-5 text-ink ${attendAccord ? "overflow-y-auto" : "line-clamp-3"}`}>
              {error ?? (streaming ? etape : dernier ? tokenizeAssistantInline(dernier.content).map((x) => x.value).join("") : v.touchez)}
            </p>
            {attendAccord && (
              <button type="button" onClick={confirmer} className={buttonClass({ className: "shrink-0 self-start" })}>
                {v.confirmer}
              </button>
            )}
          </div>
          {micro.disponible && (
            <button
              type="button"
              onClick={() => (micro.etat === "ecoute" ? finir(true) : parler())}
              disabled={attend}
              aria-label={micro.etat === "ecoute" ? v.envoyerVoix : parle ? v.interrompre : v.reprendre}
              className="grid h-11 w-11 shrink-0 place-items-center self-end rounded-full bg-brand text-ink disabled:bg-line disabled:text-ink-soft"
            >
              {attend ? (
                <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
              ) : micro.etat === "ecoute" ? (
                <ArrowUp aria-hidden="true" className="h-5 w-5" />
              ) : (
                <Mic aria-hidden="true" className="h-5 w-5" />
              )}
            </button>
          )}
        </div>
      )}

      {/* Réduite, la conversation est cachée, pas retirée : ses cartes gardent leur état. */}
      <div
        ref={filRef}
        hidden={mini}
        className="relative min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-[15px] leading-6 [overflow-wrap:anywhere]"
        aria-live="polite"
        aria-label={t.transcript}
      >
        {agent ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
            {!libre && <img src={NOURA} alt={t.portrait} width={72} height={72} className="h-18 w-18 shrink-0 rounded-full" />}
            {messages.length === 0 && (
              <p className="rounded-2xl rounded-tl-md bg-clay px-4 py-3">
                <Points />
                <span className="sr-only">{v.reflechit}</span>
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
            <img src={NOURA} alt={t.portrait} width={72} height={72} className="h-18 w-18 shrink-0 rounded-full" />
            <p className="rounded-2xl rounded-tl-md bg-clay px-4 py-3">{t.intro}</p>
          </div>
        )}

        {messages.map((m, i) =>
          m.auto ? (
            <p key={i} data-question className="text-center text-[13px] leading-5 text-ink-soft">
              {m.content}
            </p>
          ) : m.role === "user" ? (
            <p
              key={i}
              data-question
              className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-slate-deep px-4 py-2.5 text-white"
            >
              {m.image && (
                // eslint-disable-next-line @next/next/no-img-element -- photo locale, en data URL
                <img src={m.image} alt={v.photoJointe} className={`mb-2 w-auto rounded-xl ${m.vue ? "max-h-20" : "max-h-56"}`} />
              )}
              {m.document && (
                <span className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{m.document.nom}</span>
                </span>
              )}
              {m.content}
            </p>
          ) : (
            <div key={i} data-annonce={(m.annonce && i > 0) || undefined} className="space-y-2">
              <div className="w-fit max-w-full space-y-3 whitespace-pre-line rounded-2xl rounded-bl-md bg-clay px-4 py-3 text-ink">
                <AssistantText text={m.content} onNavigate={naviguer} />
                {/* Seulement sur la bulle en cours d'écriture. */}
                {!agent && streaming && i === messages.length - 1 && <Points />}
                {agent && !m.annonce && !streaming && i === messages.length - 1 && (
                  <button
                    type="button"
                    onClick={() => void ask(v.demandeAutreLangue)}
                    className="float-right -mb-2 -mr-2 -mt-1 flex h-10 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium text-ink-soft hover:text-ink"
                  >
                    <Languages aria-hidden="true" className="h-4 w-4" />
                    {v.autreLangue}
                  </button>
                )}
                {agent && (
                  <button
                    type="button"
                    onClick={() => {
                      if (lecture.cle === i) return taire();
                      deverrouiller();
                      finir(false);
                      void dire(m.content, i, m.ton);
                    }}
                    aria-label={lecture.cle === i ? v.taire : v.lire}
                    className="-mb-2 -ml-2.5 -mt-1 grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:text-ink"
                  >
                    {lecture.cle === i ? <Square aria-hidden="true" className="h-4 w-4 fill-current" /> : <Volume2 aria-hidden="true" className="h-5 w-5" />}
                  </button>
                )}
              </div>
              {!!m.cartes?.length && <AgentCards cartes={m.cartes} onAffiche={caler} onNavigate={naviguer} onAsk={ask} onPret={inscrire} onVerifier={verifier} onMontrer={montrer} />}
            </div>
          ),
        )}

        {streaming && (agent || messages.at(-1)?.role === "user") && (
          <p className="flex w-fit items-center gap-3 rounded-2xl rounded-bl-md bg-clay px-4 py-3 text-ink-soft">
            {etape}
            <Points />
          </p>
        )}

        {aVerifier && !streaming && !dernier?.content.includes(v.verifie) && (
          <p role="status" className="text-center text-[13px] leading-5 text-ink-soft">{v.verifie}</p>
        )}

        {!streaming && !etapeOuverte && !messages.some((m) => m.role === "user") && (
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


        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-err-soft py-1.5 pl-4 pr-1.5 text-ink">
            <p className="py-1.5">{error}</p>
            {messages.at(-1)?.role === "user" ? (
              <button
                type="button"
                onClick={() => {
                  const { content, image, vue, document, vocal, auto } = messages[messages.length - 1];
                  ask(content, { image, vue, document, vocal, auto, fil: messages.slice(0, -1) });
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

      {libre && !mini && (
        <div className="flex shrink-0 items-center gap-3 border-t border-line bg-clay px-4 py-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- 6 Ko, déjà à sa taille */}
          <img src={NOURA} alt="" width={44} height={44} data-scene={scene} className="chat-orbe h-11 w-11 shrink-0 rounded-full" />
          <p role="status" className="min-w-0 flex-1 leading-5 text-ink">
            <span className="flex items-center gap-2.5 font-semibold">
              {SCENES[scene][0]}
              {scene === "pense" && <Points />}
            </span>
            {gestes ? (
              <span className="block text-[13px] text-ink-soft">{camera ? v.gestesAide : v.gestesCharge}</span>
            ) : (
              SCENES[scene][1] && <span className="chat-extra block text-[13px] text-ink-soft">{SCENES[scene][1]}</span>
            )}
          </p>
          {camera && (
            <video
              ref={(video) => {
                if (video && video.srcObject !== camera) video.srcObject = camera;
              }}
              autoPlay
              muted
              playsInline
              aria-hidden="true"
              className="h-11 w-14 shrink-0 -scale-x-100 rounded-lg object-cover"
            />
          )}
          {agent && (
            <button
              type="button"
              aria-pressed={gestes}
              onClick={() => {
                setError(null);
                fermerVue();
                setGestes(!gestes);
              }}
              aria-label={gestes ? v.gestesOff : v.gestesOn}
              title={gestes ? v.gestesOff : v.gestesOn}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink ${gestes ? "bg-brand" : "hover:bg-paper"}`}
            >
              <Hand aria-hidden="true" className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      <form
        hidden={mini}
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
        className="shrink-0 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {vue.flux && (
          /* En volet ou sur un petit téléphone, l'aperçu se met à côté de son bouton : la réponse doit rester visible au-dessus. */
          <div className="mb-2 flex flex-col overflow-hidden rounded-2xl border border-line bg-clay compact:flex-row">
            <div className="relative shrink-0">
              <video
                ref={vue.video}
                autoPlay
                muted
                playsInline
                aria-label={v.vueApercu}
                className="block h-[min(15rem,30dvh)] w-full bg-slate-deep object-contain compact:h-auto compact:max-h-40 compact:min-h-28 compact:w-37"
              />
              {vue.plusieurs && (
                <button
                  type="button"
                  onClick={() => void vue.retourner().then((ok) => ok || setError(v.vueRefus))}
                  aria-label={v.vueTourner}
                  title={v.vueTourner}
                  className="absolute bottom-0 right-0 grid h-11 w-11 place-items-center text-white"
                >
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-deep">
                    <SwitchCamera aria-hidden="true" className="h-4 w-4" />
                  </span>
                </button>
              )}
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-3 p-2.5 compact:flex-col compact:items-stretch compact:justify-between compact:gap-1.5">
              <p className="min-w-0 flex-1 text-[13px] leading-[1.35] text-ink-soft">{v.vueAide}</p>
              <button type="button" onClick={() => void ask(v.vueQuestion)} disabled={streaming} className={buttonClass({ className: "shrink-0" })}>
                {v.vueQuestion}
              </button>
            </div>
          </div>
        )}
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
        {(lit || document_) && (
          <div className="mb-2 flex min-h-11 w-fit max-w-full items-center gap-2 rounded-xl border border-line bg-clay pl-3 text-sm text-ink">
            {lit ? <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" /> : <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />}
            <span role="status" className="min-w-0 py-2 pr-1">
              <span className="block truncate font-medium">{lit ? v.docLecture(lit) : document_?.nom}</span>
              {document_?.coupe && <span className="block text-[13px] text-ink-soft">{v.docCoupe}</span>}
            </span>
            {lit ? <span className="w-2" /> : (
              <button type="button" onClick={() => setDocument(null)} aria-label={v.docRetirer} className="grid h-11 w-11 shrink-0 place-items-center">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
        {/* L'anneau de focus entoure la zone entière ; sur le champ seul, il
            touchait le bouton et la mention. */}
        <div className="flex items-end gap-1 rounded-[1.75rem] border border-line-strong bg-paper p-1 focus-within:border-ink focus-within:outline-1 focus-within:outline-ink">
          {agent && (libre || micro.etat === "repos") && (
            <>
              <button type="button" onClick={() => photoRef.current?.click()} aria-label={v.photo} className={BOUTON_CHAMP}>
                <Paperclip aria-hidden="true" className="h-5 w-5" />
              </button>
              {!!navigator.mediaDevices?.getUserMedia && (
                <button
                  type="button"
                  onClick={() => void montrerCamera()}
                  aria-pressed={!!vue.flux}
                  aria-label={vue.flux ? v.vueOff : v.vueOn}
                  title={vue.flux ? v.vueOff : v.vueOn}
                  className={vue.flux ? "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-ink" : BOUTON_CHAMP}
                >
                  <Camera aria-hidden="true" className="h-5 w-5" />
                </button>
              )}
              {/* Sur téléphone, le système propose lui-même l'appareil photo ou la galerie. */}
              <input
                ref={photoRef}
                type="file"
                accept="image/*,.pdf,.doc,.docx,.odt,.xlsx,.csv,.txt,.log,.rsc,.md,text/plain"
                hidden
                onChange={(e) => {
                  void joindre(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          {libre || micro.etat === "repos" ? (
            /* 16 px partout : en dessous, iOS zoome sur la page à la saisie. */
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                // On écrit : le micro se retire, il se rouvrira après la réponse.
                if (e.target.value) finir(false);
              }}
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
                onClick={() => finir(false)}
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
              if (micro.etat === "ecoute") finir(true);
              else if (dicter) parler();
              else void ask(draft);
            }}
            disabled={attend || (micro.etat === "repos" && !dicter && vide)}
            aria-label={micro.etat === "ecoute" ? v.envoyerVoix : !dicter ? t.send : !libre ? v.parler : parle ? v.interrompre : v.reprendre}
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
        <p hidden={!!vue.flux} className="chat-extra mt-2 text-center text-[13px] leading-5 text-ink-soft">
          {t.disclaimer}{" "}
          <Link
            href={agent ? "/admin/support" : locale === "en" ? "/en/contact" : "/contact"}
            onClick={naviguer}
            className="whitespace-nowrap font-medium text-ink underline underline-offset-2"
          >
            {t.human}
          </Link>
          {agent && (
            <>
              {" · "}
              <button type="button" onClick={() => void oublier()} disabled={streaming} className="whitespace-nowrap font-medium text-ink underline underline-offset-2">
                {v.oublier}
              </button>
            </>
          )}
        </p>
      </form>
    </dialog>
  );
}
