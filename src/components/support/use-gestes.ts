"use client";

import { useEffect, useRef, useState } from "react";
import { guetteurGestes, type Geste } from "./agent-ui";

/* Le moteur vient de chez nous (copié par « prebuild ») : c'est du code, il ne se
   charge pas depuis un serveur tiers. Le modèle n'est que des données. */
const MOTEUR = "/mediapipe";
const MODELE = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
const PAS = 120;

/**
 * Gestes devant la caméra, lus par MediaPipe DANS le navigateur : aucune image
 * ne quitte l'appareil. Tout s'éteint dès que `actif` retombe.
 */
export function useGestes(actif: boolean, onGeste: (geste: Geste) => void, onPanne: (raison: "refus" | "panne") => void) {
  const [flux, setFlux] = useState<MediaStream | null>(null);
  const rappels = useRef({ onGeste, onPanne });
  useEffect(() => {
    rappels.current = { onGeste, onPanne };
  });

  useEffect(() => {
    if (!actif) return;
    let fini = false;
    let minuteur: number | undefined;
    let camera: MediaStream | undefined;
    let lecteur: { close(): void } | undefined;
    const eteindre = () => {
      fini = true;
      window.clearTimeout(minuteur);
      camera?.getTracks().forEach((piste) => piste.stop());
      lecteur?.close();
      lecteur = undefined;
      setFlux(null);
    };
    void (async () => {
      try {
        // La caméra d'abord : refusée, on ne télécharge rien.
        camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 320, height: 240 } });
      } catch {
        if (!fini) rappels.current.onPanne("refus");
        return;
      }
      if (fini) return eteindre();
      try {
        const { FilesetResolver, GestureRecognizer } = await import("@mediapipe/tasks-vision");
        const mains = await GestureRecognizer.createFromOptions(await FilesetResolver.forVisionTasks(MOTEUR), {
          baseOptions: { modelAssetPath: MODELE },
          runningMode: "VIDEO",
          numHands: 1,
        });
        lecteur = mains;
        if (fini) return eteindre();
        const video = document.createElement("video");
        video.muted = video.playsInline = true;
        video.srcObject = camera;
        await video.play();
        if (fini) return eteindre();
        setFlux(camera);
        const entendre = guetteurGestes();
        const lire = () => {
          if (fini) return;
          try {
            const maintenant = performance.now();
            const meilleur = mains.recognizeForVideo(video, maintenant).gestures[0]?.[0];
            const geste = entendre(meilleur?.categoryName, meilleur?.score ?? 0, maintenant);
            if (geste) rappels.current.onGeste(geste);
          } catch {
            eteindre();
            return rappels.current.onPanne("panne");
          }
          minuteur = window.setTimeout(lire, PAS);
        };
        lire();
      } catch {
        const encore = !fini;
        eteindre();
        if (encore) rappels.current.onPanne("panne");
      }
    })();
    return eteindre;
  }, [actif]);

  return flux;
}
