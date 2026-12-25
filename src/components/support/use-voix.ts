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
) {
  const t = VOIX_UI[locale];
  const [etat, setEtat] = useState<"repos" | "ecoute" | "transcription">("repos");
  const [secondes, setSecondes] = useState(0);
  const enCours = useRef<{ recorder: MediaRecorder; garder: boolean } | null>(null);
  /** Lu par des suites d'appels plus longues qu'un rendu : l'état React y serait périmé. */
  const occupe = useRef(false);
  /** Numéro de la demande : fermer pendant l'autorisation du micro la périme. */
  const demande = useRef(0);
  const monte = useRef(true);
  const rappels = useRef({ onTexte, onArret, onNiveau });
  useEffect(() => {
    rappels.current = { onTexte, onArret, onNiveau };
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

  async function demarrer(mainsLibres = false) {
    if (occupe.current) return;
    occupe.current = true;
    const moi = ++demande.current;
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      auRepos();
      if (monte.current && demande.current === moi) rappels.current.onArret("refus", (err as Error).name === "NotFoundError" ? t.absent : t.refuse);
      return;
    }
    const couper = () => flux.getTracks().forEach((piste) => piste.stop());
    // Conversation fermée pendant la demande d'autorisation.
    if (!monte.current || demande.current !== moi) {
      couper();
      return auRepos();
    }

    // WebM sur Android et ordinateur, MP4 sur iPhone et iPad : Mistral lit les deux.
    const type = ["audio/webm;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(flux, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    const morceaux: Blob[] = [];
    const session = { recorder, garder: false };
    recorder.ondataavailable = (e) => morceaux.push(e.data);
    const entendre = mainsLibres ? guetteur() : null;
    const arreterMesure = mesurerNiveau(flux, (niveau) => {
      rappels.current.onNiveau(niveau);
      const vu = entendre?.(niveau);
      if (vu === "fini") finir(true);
      else if (vu === "personne") {
        finir(false);
        rappels.current.onArret("personne", "");
      }
    });
    recorder.onstop = () => {
      arreterMesure();
      couper();
      enCours.current = null;
      if (session.garder && monte.current) void transcrire(new Blob(morceaux, { type: recorder.mimeType || "audio/mp4" }), moi);
      else auRepos();
    };
    enCours.current = session;
    setSecondes(0);
    recorder.start();
    setEtat("ecoute");
  }

  return {
    disponible: typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
    etat,
    secondes,
    demarrer,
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

  const taire = useCallback(() => {
    tour.current++;
    lecteur().pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    setCle(null);
  }, []);
  useEffect(() => taire, [taire]);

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

  return { cle, lire, taire };
}
