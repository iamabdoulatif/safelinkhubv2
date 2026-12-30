"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { enJpeg } from "./photo";

type Cote = "environment" | "user";

/**
 * Ce que Noura voit : la caméra, en direct à l'écran. Rien ne part tout seul ;
 * `prendre` rend l'image de l'instant, au moment où une question est posée.
 */
export function useVue(onCoupee: () => void) {
  const [flux, setFlux] = useState<MediaStream | null>(null);
  const [plusieurs, setPlusieurs] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const actuel = useRef<MediaStream | null>(null);
  const cote = useRef<Cote>("environment");
  /** Numéro de la demande : fermer pendant l'autorisation la périme. */
  const demande = useRef(0);
  const coupee = useRef(onCoupee);
  useEffect(() => {
    coupee.current = onCoupee;
  });

  const eteindre = useCallback(() => {
    actuel.current?.getTracks().forEach((piste) => piste.stop());
    actuel.current = null;
    setFlux(null);
  }, []);
  const fermer = useCallback(() => {
    demande.current++;
    eteindre();
  }, [eteindre]);
  useEffect(() => fermer, [fermer]);
  useEffect(() => {
    if (video.current) video.current.srcObject = flux;
  }, [flux]);

  const ouvrir = useCallback(async (vers: Cote = "environment"): Promise<boolean> => {
    const numero = ++demande.current;
    // L'ancienne d'abord : un téléphone n'ouvre pas ses deux caméras à la fois.
    eteindre();
    try {
      const nouveau = await navigator.mediaDevices.getUserMedia({ video: { facingMode: vers, width: { ideal: 1600 }, height: { ideal: 1200 } } });
      if (numero !== demande.current) {
        nouveau.getTracks().forEach((piste) => piste.stop());
        return false;
      }
      cote.current = vers;
      actuel.current = nouveau;
      // Débranchée, ou reprise par un appel : l'aperçu figé ferait croire qu'elle voit encore.
      nouveau.getVideoTracks()[0].onended = () => {
        fermer();
        coupee.current();
      };
      setFlux(nouveau);
      const appareils = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      setPlusieurs(appareils.filter((a) => a.kind === "videoinput").length > 1);
      return true;
    } catch {
      return false;
    }
  }, [eteindre, fermer]);

  const retourner = useCallback(() => ouvrir(cote.current === "environment" ? "user" : "environment"), [ouvrir]);

  /** L'image de l'instant ; rien si la caméra est éteinte ou n'a encore rien montré. */
  const prendre = useCallback((): string | undefined => {
    const v = video.current;
    if (!actuel.current || !v?.videoWidth) return undefined;
    try {
      return enJpeg(v, v.videoWidth, v.videoHeight);
    } catch {
      return undefined;
    }
  }, []);

  return { flux, video, plusieurs, ouvrir, retourner, fermer, prendre };
}
