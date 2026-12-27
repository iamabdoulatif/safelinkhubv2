"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, Loader2, ScanLine, X } from "lucide-react";
import Button from "@/components/ui/Button";
import type { MikrotikLabel } from "@/lib/mikrotik/label-parse";
import { useTr } from "@/lib/i18n/phrases/client";

const MAX_EDGE = 2000;

/** Réduit la photo (un 12 Mpx de téléphone pèse plusieurs Mo) en JPEG ≤ 2000 px. */
async function toJpeg(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("photo illisible"))), "image/jpeg", 0.9),
  );
}

/**
 * « Scanner l'étiquette » : la photo de l'étiquette (ou du guide) est lue par
 * l'IA du SaaS (/api/router/label-scan) et les champs remontent au formulaire.
 * Téléphone : l'appareil photo natif (meilleure mise au point). Ordinateur :
 * la webcam, avec un aperçu ; sinon, une image du disque.
 *
 * L'utilisateur VÉRIFIE ensuite les valeurs : l'OCR peut confondre 0/O, 1/I, 6/G.
 */
export default function LabelScanButton({ onResult }: { onResult: (label: MikrotikLabel) => void }) {
  const tr = useTr();
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (stream && videoRef.current) videoRef.current.srcObject = stream;
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [stream]);

  async function send(photo: Blob) {
    setError(null);
    setBusy(true);
    try {
      const body = new FormData();
      body.append("image", photo, "etiquette.jpg");
      const res = await fetch("/api/router/label-scan", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { label?: MikrotikLabel; error?: string };
      if (!res.ok || !data.label) return setError(data.error ?? tr("Échec du scan. Réessayez."));
      if (!data.label.password && !data.label.serial) {
        return setError(tr("Étiquette illisible : rapprochez-vous, sans reflet, texte bien droit."));
      }
      onResult(data.label);
    } catch {
      setError(tr("Réseau indisponible. Réessayez."));
    } finally {
      setBusy(false);
    }
  }

  async function fromFile(file: File) {
    try {
      const bitmap = await createImageBitmap(file);
      await send(await toJpeg(bitmap, bitmap.width, bitmap.height));
    } catch {
      setError(tr("Image illisible. Réessayez avec une autre photo."));
    }
  }

  async function start() {
    setError(null);
    // Écran tactile : l'appareil photo natif fait mieux qu'une image de webcam.
    if (window.matchMedia("(pointer: coarse)").matches || !navigator.mediaDevices?.getUserMedia) {
      inputRef.current?.click();
      return;
    }
    try {
      setStream(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        }),
      );
    } catch {
      inputRef.current?.click(); // caméra refusée ou absente : une image du disque
    }
  }

  async function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const photo = await toJpeg(video, video.videoWidth, video.videoHeight);
    setStream(null);
    await send(photo);
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void fromFile(file);
          e.target.value = ""; // permet de re-scanner le même fichier
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => void start()}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-line-soft bg-clay px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-ink disabled:opacity-60"
      >
        {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <ScanLine aria-hidden="true" className="h-4 w-4" />}
        {busy ? tr("Lecture de l'étiquette…") : tr("Scanner l'étiquette (caméra)")}
      </button>
      {error && <p className="mt-2 text-sm text-err">{tr(error)}</p>}

      {stream && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-deep/70 p-4" role="dialog" aria-modal="true" aria-label={tr("Photo de l'étiquette")}>
          <div className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-paper shadow-modal">
            <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
              <p className="text-sm font-semibold text-ink">{tr("Cadrez l'étiquette, texte net et sans reflet")}</p>
              <button type="button" onClick={() => setStream(null)} aria-label={tr("Fermer")} className="rounded p-1 text-ink-soft hover:text-ink">
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full bg-black object-contain" />
            <div className="flex flex-wrap gap-2 p-4">
              <Button onClick={() => void capture()}>
                <Camera aria-hidden="true" className="h-4 w-4" />
                {tr("Prendre la photo")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setStream(null);
                  inputRef.current?.click();
                }}
              >
                <ImageUp aria-hidden="true" className="h-4 w-4" />
                {tr("Choisir une image")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
