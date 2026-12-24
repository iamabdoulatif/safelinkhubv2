"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { blocs, phrases, VOIX_UI } from "./agent-ui";
import type { AssistantUiLocale } from "./support-chat-ui";

/** Une question parlée tient en une minute ; au-delà, elle part d'elle-même. */
const MAX_SECONDES = 60;

/** Le micro : enregistre, fait transcrire, rend le texte. */
export function useMicro(locale: AssistantUiLocale, onTexte: (texte: string) => void, onErreur: (message: string) => void) {
  const t = VOIX_UI[locale];
  const [etat, setEtat] = useState<"repos" | "ecoute" | "transcription">("repos");
  const [secondes, setSecondes] = useState(0);
  const enCours = useRef<{ recorder: MediaRecorder; garder: boolean } | null>(null);
  const monte = useRef(true);
  const rappels = useRef({ onTexte, onErreur });
  useEffect(() => {
    rappels.current = { onTexte, onErreur };
  });

  const finir = useCallback((garder: boolean) => {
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

  async function transcrire(audio: Blob) {
    setEtat("transcription");
    try {
      const form = new FormData();
      form.append("audio", audio, "voix");
      form.append("langue", locale);
      const response = await fetch("/api/admin/agent/voix", { method: "POST", body: form });
      const reponse = await response.json().catch(() => null);
      if (!monte.current) return;
      if (response.ok && reponse?.texte) rappels.current.onTexte(reponse.texte);
      else rappels.current.onErreur(reponse?.error ?? t.panne);
    } catch {
      if (monte.current) rappels.current.onErreur(t.panne);
    } finally {
      if (monte.current) setEtat("repos");
    }
  }

  async function demarrer() {
    if (etat !== "repos") return;
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      rappels.current.onErreur((err as Error).name === "NotFoundError" ? t.absent : t.refuse);
      return;
    }
    const couper = () => flux.getTracks().forEach((piste) => piste.stop());
    // Conversation fermée pendant la demande d'autorisation.
    if (!monte.current || enCours.current) return couper();

    // WebM sur Android et ordinateur, MP4 sur iPhone et iPad : Mistral lit les deux.
    const type = ["audio/webm;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(flux, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    const morceaux: Blob[] = [];
    const session = { recorder, garder: false };
    recorder.ondataavailable = (e) => morceaux.push(e.data);
    recorder.onstop = () => {
      couper();
      enCours.current = null;
      if (session.garder && monte.current) void transcrire(new Blob(morceaux, { type: recorder.mimeType || "audio/mp4" }));
      else if (monte.current) setEtat("repos");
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
    envoyer: () => finir(true),
    annuler: () => finir(false),
  };
}

/** Un dixième de seconde de silence : 45 octets d'en-tête WAV, puis des 0x80. */
const SILENCE = `data:audio/wav;base64,UklGRkMDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YR8DAACA${"gICA".repeat(266)}`;

/* Voix de secours : la première française d'un Mac ou d'un iPhone est Thomas. */
const FEMININES = /am[ée]lie|audrey|aur[ée]lie|marie|hortense|julie|denise|[ée]lo[ïi]se|vivienne|c[ée]line|google fran|samantha|karen|ava|jenny|aria|zira|hazel|female|google us/i;

/**
 * Noura lit ses réponses, morceau par morceau : le suivant se prépare pendant
 * que l'on écoute. Voix en panne ou quota atteint : la voix de l'appareil prend
 * le relais à l'endroit où l'on en est.
 */
export function useLecture(locale: AssistantUiLocale) {
  const [cle, setCle] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** Numéro de la lecture en cours : en lancer une autre, ou se taire, périme la précédente. */
  const tour = useRef(0);

  const taire = useCallback(() => {
    tour.current++;
    audio.current?.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    setCle(null);
  }, []);
  useEffect(() => taire, [taire]);

  /** iOS ne laisse parler une page qu'après un son lancé PAR un geste, sur ce même lecteur. */
  const deverrouiller = () => {
    audio.current ??= new Audio();
    audio.current.src = SILENCE;
    audio.current.play().catch(() => {});
    if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  };

  async function charger(texte: string): Promise<string> {
    const reponse = await fetch("/api/admin/agent/parole", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texte, langue: locale }),
    });
    if (!reponse.ok) throw new Error(String(reponse.status));
    return URL.createObjectURL(await reponse.blob());
  }

  async function jouer(url: string) {
    const lecteur = (audio.current ??= new Audio());
    try {
      await new Promise<void>((fini, rate) => {
        // « pause » arrive aussi quand on fait taire Noura : la promesse se termine toujours.
        lecteur.onended = lecteur.onpause = () => fini();
        lecteur.onerror = () => rate(new Error("lecture"));
        lecteur.src = url;
        lecteur.play().catch(rate);
      });
    } finally {
      lecteur.onended = lecteur.onpause = lecteur.onerror = null;
      URL.revokeObjectURL(url);
    }
  }

  function lireAppareil(morceaux: string[]): Promise<void> {
    if (!("speechSynthesis" in window)) return Promise.resolve();
    const voix = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(locale) && FEMININES.test(v.name));
    return new Promise((fini) => {
      morceaux.forEach((m, i) => {
        const dire = new SpeechSynthesisUtterance(m);
        dire.lang = voix?.lang ?? (locale === "en" ? "en-US" : "fr-FR");
        if (voix) dire.voice = voix;
        if (i === morceaux.length - 1) dire.onend = dire.onerror = () => fini();
        speechSynthesis.speak(dire);
      });
    });
  }

  /** `geste` : lancé par un appui sur le haut-parleur (sinon, l'envoi du vocal a déjà déverrouillé). */
  async function lire(texte: string, nouvelleCle: number, geste = false) {
    taire();
    const moi = tour.current;
    const lues = phrases(texte, VOIX_UI[locale].laPage);
    const morceaux = blocs(lues);
    if (morceaux.length === 0) return;
    if (geste) deverrouiller();
    setCle(nouvelleCle);
    let i = 0;
    try {
      let suivant = charger(morceaux[0]);
      for (; i < morceaux.length; i++) {
        const url = await suivant;
        if (tour.current !== moi) return URL.revokeObjectURL(url);
        if (i + 1 < morceaux.length) {
          suivant = charger(morceaux[i + 1]);
          suivant.catch(() => {}); // l'échec est traité au tour suivant
        }
        await jouer(url);
        if (tour.current !== moi) return;
      }
    } catch {
      // Phrase par phrase : Chrome s'arrête au bout de 15 s d'une même lecture.
      if (tour.current === moi) await lireAppareil(i === 0 ? lues : morceaux.slice(i));
    }
    if (tour.current === moi) setCle(null);
  }

  return { cle, lire, taire, deverrouiller };
}
