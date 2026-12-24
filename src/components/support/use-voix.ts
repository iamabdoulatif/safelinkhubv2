"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { phrases, VOIX_UI } from "./agent-ui";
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

/** La voix de l'appareil lit les réponses : gratuit, immédiat, sans envoi. */
export function useLecture(locale: AssistantUiLocale) {
  const disponible = typeof window !== "undefined" && "speechSynthesis" in window;
  const [cle, setCle] = useState<number | null>(null);

  const taire = useCallback(() => {
    if (disponible) speechSynthesis.cancel();
    setCle(null);
  }, [disponible]);

  useEffect(() => () => {
    if (disponible) speechSynthesis.cancel();
  }, [disponible]);

  function lire(texte: string, nouvelleCle: number) {
    if (!disponible) return;
    speechSynthesis.cancel();
    const morceaux = phrases(texte, VOIX_UI[locale].laPage).map((phrase) => {
      const dire = new SpeechSynthesisUtterance(phrase);
      dire.lang = locale === "en" ? "en-US" : "fr-FR";
      return dire;
    });
    if (morceaux.length === 0) return;
    morceaux[morceaux.length - 1].onend = () => setCle((c) => (c === nouvelleCle ? null : c));
    setCle(nouvelleCle);
    morceaux.forEach((m) => speechSynthesis.speak(m));
  }

  /** iOS ne laisse parler une page qu'après une parole lancée PAR un geste. */
  const deverrouiller = () => {
    if (disponible) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  };

  return { disponible, cle, lire, taire, deverrouiller };
}
