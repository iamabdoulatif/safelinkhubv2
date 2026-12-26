"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ton } from "@/lib/ai/ton";
import { blocs, guetteur, langueDe, phrases, VOIX_UI } from "./agent-ui";
import { lecteur } from "./noura-ecran";
import type { AssistantUiLocale } from "./support-chat-ui";

/** Une question parlée tient en une minute ; au-delà, elle part d'elle-même. */
const MAX_SECONDES = 60;
/** Les routes « voix » et « parole » ; le portail captif a les siennes, sans session. */
const ESPACE_CLIENT = (quoi: "voix" | "parole") => `/api/admin/agent/${quoi}`;

/** Peut-on lui couper la parole à la voix ? Pas sur iPhone ni iPad : micro ouvert, iOS baisse le son de la page. */
export const INTERRUPTIBLE = typeof navigator !== "undefined" && !/iPhone|iPad/.test(navigator.userAgent) && !(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Pourquoi le micro s'arrête sans rien rendre. */
export type Arret = "refus" | "vide" | "panne" | "personne";

/**
 * Le micro : enregistre, fait transcrire, rend le texte. En mains libres, il
 * s'arrête de lui-même quand on se tait.
 */
export function useMicro(
  locale: AssistantUiLocale,
  onTexte: (texte: string) => void,
  onArret: (raison: Arret, message: string) => void,
  /** 0 à 1, vingt fois par seconde : de quoi animer l'écran sans re-rendre. */
  onNiveau: (niveau: number) => void,
  adresse = ESPACE_CLIENT,
  /** On lui a parlé pendant qu'elle parlait (voir `veiller`). */
  onCoupe: () => void = () => {},
) {
  const t = VOIX_UI[locale];
  const [etat, setEtat] = useState<"repos" | "ecoute" | "transcription">("repos");
  const [secondes, setSecondes] = useState(0);
  const enCours = useRef<{ recorder: MediaRecorder; garder: boolean; ecouter: (mainsLibres: boolean) => void } | null>(null);
  /** Micro ouvert pendant que Noura parle : rien ne part tant que personne ne lui coupe la parole. */
  const veille = useRef(false);
  /** Écoute demandée alors que la veille s'ouvrait encore : mains libres ou non. */
  const bascule = useRef<boolean | null>(null);
  /** Lu par des suites d'appels plus longues qu'un rendu : l'état React y serait périmé. */
  const occupe = useRef(false);
  /** Numéro de la demande : fermer pendant l'autorisation du micro la périme. */
  const demande = useRef(0);
  const monte = useRef(true);
  const rappels = useRef({ onTexte, onArret, onNiveau, onCoupe });
  useEffect(() => {
    rappels.current = { onTexte, onArret, onNiveau, onCoupe };
  });

  const auRepos = useCallback(() => {
    occupe.current = false;
    if (monte.current) setEtat("repos");
  }, []);

  const finir = useCallback((garder: boolean) => {
    if (!garder) demande.current++;
    const e = enCours.current;
    if (!e || e.recorder.state === "inactive") return;
    e.garder = garder;
    e.recorder.stop();
  }, []);

  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
      finir(false);
    };
  }, [finir]);

  useEffect(() => {
    if (etat !== "ecoute") return;
    const debut = Date.now();
    const id = setInterval(() => {
      const s = Math.floor((Date.now() - debut) / 1000);
      setSecondes(s);
      if (s >= MAX_SECONDES) finir(true);
    }, 250);
    return () => clearInterval(id);
  }, [etat, finir]);

  async function transcrire(audio: Blob, moi: number) {
    setEtat("transcription");
    try {
      const form = new FormData();
      form.append("audio", audio, "voix");
      form.append("langue", locale);
      const response = await fetch(adresse("voix"), { method: "POST", body: form });
      const reponse = await response.json().catch(() => null);
      auRepos();
      if (!monte.current || demande.current !== moi) return;
      if (response.ok && reponse?.texte) rappels.current.onTexte(reponse.texte);
      else rappels.current.onArret(response.status === 422 ? "vide" : "panne", reponse?.error ?? t.panne);
    } catch {
      auRepos();
      if (monte.current) rappels.current.onArret("panne", t.panne);
    }
  }

  /**
   * Noura parle : le micro reste ouvert pour qu'on puisse la couper (« stop »).
   * Seulement s'il est déjà autorisé, pour ne pas poser la question avant sa
   * première phrase.
   */
  async function veiller() {
    if (!INTERRUPTIBLE || occupe.current) return;
    occupe.current = veille.current = true;
    bascule.current = null;
    const moi = demande.current;
    const permis = await navigator.permissions?.query({ name: "microphone" as PermissionName }).then((p) => p.state === "granted", () => false);
    const voulu = monte.current && demande.current === moi;
    occupe.current = veille.current = false;
    if (voulu && bascule.current !== null) return demarrer(bascule.current);
    if (voulu && permis) return demarrer(true, true);
  }
  /** Elle s'est tue sans qu'on lui parle (bouton, geste) : le micro se ferme aussi. */
  function finirVeille() {
    if (veille.current && bascule.current === null) finir(false);
  }

  async function demarrer(mainsLibres = false, enVeille = false) {
    // Elle vient de finir, ou on touche le micro : la veille devient une vraie écoute.
    if (!enVeille && veille.current) {
      if (enCours.current) enCours.current.ecouter(mainsLibres);
      else bascule.current = mainsLibres;
      return;
    }
    if (occupe.current) return;
    occupe.current = true;
    veille.current = enVeille;
    const moi = ++demande.current;
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      auRepos();
      veille.current = false;
      if (monte.current && demande.current === moi) rappels.current.onArret("refus", (err as Error).name === "NotFoundError" ? t.absent : t.refuse);
      return;
    }
    const couper = () => flux.getTracks().forEach((piste) => piste.stop());
    // Conversation fermée pendant la demande d'autorisation.
    if (!monte.current || demande.current !== moi) {
      couper();
      veille.current = false;
      return auRepos();
    }

    // WebM sur Android et ordinateur, MP4 sur iPhone et iPad : Mistral lit les deux.
    const type = ["audio/webm;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    let depuis = 0;
    /** Une prise neuve ; celle d'avant, s'il y en a une, est jetée. */
    const enregistrer = () => {
      const avant = enCours.current?.recorder;
      if (avant) {
        avant.ondataavailable = avant.onstop = null;
        if (avant.state !== "inactive") avant.stop();
      }
      const recorder = new MediaRecorder(flux, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
      const morceaux: Blob[] = [];
      recorder.ondataavailable = (e) => morceaux.push(e.data);
      recorder.onstop = () => {
        const garder = enCours.current?.garder;
        arreterMesure();
        couper();
        enCours.current = null;
        veille.current = false;
        if (garder && monte.current) void transcrire(new Blob(morceaux, { type: recorder.mimeType || "audio/mp4" }), moi);
        else auRepos();
      };
      enCours.current = { recorder, garder: false, ecouter };
      depuis = Date.now();
      recorder.start();
    };
    let entendre: ReturnType<typeof guetteur> | null = null;
    const ecouter = (libre: boolean) => {
      veille.current = false;
      entendre = libre ? guetteur() : null;
      enregistrer();
      setSecondes(0);
      setEtat("ecoute");
    };
    const arreterMesure = mesurerNiveau(flux, (niveau) => {
      const vu = entendre?.(niveau);
      if (veille.current) {
        if (vu === "parle") {
          veille.current = false;
          setSecondes(0);
          setEtat("ecoute");
          rappels.current.onCoupe();
        } // La prise ne garde que le dernier instant : sa propre voix n'a pas à partir avec la nôtre.
        else if (niveau < 0.012 && Date.now() - depuis > 1500) enregistrer();
        return;
      }
      rappels.current.onNiveau(niveau);
      if (vu === "fini") finir(true);
      else if (vu === "personne") {
        finir(false);
        rappels.current.onArret("personne", "");
      }
    });
    if (!enVeille) return ecouter(mainsLibres);
    if (bascule.current !== null) return ecouter(bascule.current);
    // Plus exigeant qu'en écoute : l'écho de Noura ne doit pas passer pour quelqu'un.
    entendre = guetteur({ attente: Infinity, plancher: 0.025 });
    enregistrer();
  }

  return {
    disponible: typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
    etat,
    secondes,
    demarrer,
    veiller,
    finirVeille,
    finir,
  };
}

/** Le niveau sonore du micro, toutes les 50 ms. Navigateur muet là-dessus : rien n'est mesuré, l'envoi reste au doigt. */
function mesurerNiveau(flux: MediaStream, suivre: (niveau: number) => void) {
  const contexte = new AudioContext();
  const analyse = contexte.createAnalyser();
  analyse.fftSize = 2048;
  contexte.createMediaStreamSource(flux).connect(analyse);
  void contexte.resume().catch(() => {});
  const onde = new Float32Array(analyse.fftSize);
  const id = setInterval(() => {
    if (contexte.state !== "running") return;
    analyse.getFloatTimeDomainData(onde);
    suivre(Math.sqrt(onde.reduce((s, x) => s + x * x, 0) / onde.length));
  }, 50);
  return () => {
    clearInterval(id);
    void contexte.close().catch(() => {});
  };
}

export type Reste = { texte: string; tout: string; cle: number; ton?: Ton };

/* Voix de secours : la première française d'un Mac ou d'un iPhone est Thomas. */
const FEMININES = /am[ée]lie|audrey|aur[ée]lie|marie|hortense|julie|denise|[ée]lo[ïi]se|vivienne|c[ée]line|google fran|samantha|karen|ava|jenny|aria|zira|hazel|female|google us/i;

/**
 * Noura lit ses réponses, morceau par morceau : le suivant se prépare pendant
 * que l'on écoute. Voix en panne ou quota atteint : la voix de l'appareil prend
 * le relais à l'endroit où l'on en est.
 */
export function useLecture(locale: AssistantUiLocale, adresse = ESPACE_CLIENT) {
  const [cle, setCle] = useState<number | null>(null);
  /** Numéro de la lecture en cours : en lancer une autre, ou se taire, périme la précédente. */
  const tour = useRef(0);
  /** Ce qu'il reste à dire, pour reprendre après un simple bruit. */
  const reste = useRef<Reste | null>(null);

  const taire = useCallback(() => {
    tour.current++;
    lecteur().pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    setCle(null);
  }, []);
  useEffect(() => taire, [taire]);
  /** On lui coupe la parole : elle se tait, et rend ce qu'elle n'a pas fini de dire. */
  const interrompre = useCallback(() => {
    taire();
    return reste.current;
  }, [taire]);

  async function charger(texte: string, langue: AssistantUiLocale, ton?: Ton): Promise<string> {
    const reponse = await fetch(adresse("parole"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texte, langue, ton }),
    });
    if (!reponse.ok) throw new Error(String(reponse.status));
    return URL.createObjectURL(await reponse.blob());
  }

  async function jouer(url: string) {
    const son = lecteur();
    try {
      await new Promise<void>((fini, rate) => {
        // « pause » arrive aussi quand on fait taire Noura : la promesse se termine toujours.
        son.onended = son.onpause = () => fini();
        son.onerror = () => rate(new Error("lecture"));
        son.src = url;
        son.play().catch(rate);
      });
    } finally {
      son.onended = son.onpause = son.onerror = null;
      URL.revokeObjectURL(url);
    }
  }

  function lireAppareil(morceaux: string[], langue: AssistantUiLocale): Promise<void> {
    if (!("speechSynthesis" in window)) return Promise.resolve();
    const voix = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(langue) && FEMININES.test(v.name));
    return new Promise((fini) => {
      morceaux.forEach((m, i) => {
        const dire = new SpeechSynthesisUtterance(m);
        dire.lang = voix?.lang ?? (langue === "en" ? "en-US" : "fr-FR");
        if (voix) dire.voice = voix;
        if (i === morceaux.length - 1) dire.onend = dire.onerror = () => fini();
        speechSynthesis.speak(dire);
      });
    });
  }

  /** Rend `true` si Noura est allée au bout, `false` si on l'a interrompue. */
  async function lire(texte: string, nouvelleCle: number, ton?: Ton): Promise<boolean> {
    taire();
    const moi = tour.current;
    const langue = langueDe(texte, locale);
    const lues = phrases(texte, VOIX_UI[langue].laPage);
    const morceaux = blocs(lues);
    if (morceaux.length === 0) return true;
    setCle(nouvelleCle);
    let i = 0;
    try {
      let suivant = charger(morceaux[0], langue, ton);
      for (; i < morceaux.length; i++) {
        reste.current = { texte: morceaux.slice(i).join("\n"), tout: texte, cle: nouvelleCle, ton };
        const url = await suivant;
        if (tour.current !== moi) {
          URL.revokeObjectURL(url);
          return false;
        }
        if (i + 1 < morceaux.length) {
          suivant = charger(morceaux[i + 1], langue, ton);
          suivant.catch(() => {}); // l'échec est traité au tour suivant
        }
        await jouer(url);
        if (tour.current !== moi) return false;
      }
    } catch {
      // Phrase par phrase : Chrome s'arrête au bout de 15 s d'une même lecture.
      if (tour.current === moi) await lireAppareil(i === 0 ? lues : morceaux.slice(i), langue);
    }
    if (tour.current !== moi) return false;
    setCle(null);
    return true;
  }

  return { cle, lire, taire, interrompre };
}
