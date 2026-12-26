"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import FancyLoader from "@/components/FancyLoader";
import { useTr } from "@/lib/i18n/phrases/client";

const RETRY_MS = 5_000;
const SLOW_AFTER_MS = 5 * 60_000;

/**
 * Attente d'un routeur qui redémarre ou qu'on a débranché : relit son état
 * jusqu'à ce qu'il réponde, puis prévient l'appelant (ou recharge la page).
 */
export default function RouterReconnecting({
  routerId,
  routerName,
  delayMs = 0,
  onOnline,
}: {
  routerId: string;
  routerName: string;
  /** Délai avant le premier essai : juste après l'installation, le routeur répond encore quelques secondes. */
  delayMs?: number;
  onOnline?: () => void;
}) {
  const tr = useTr();
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  const onOnlineRef = useRef(onOnline);
  useEffect(() => {
    onOnlineRef.current = onOnline;
  });

  useEffect(() => {
    let cancelled = false;
    let timer = window.setTimeout(check, delayMs);
    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);

    async function check() {
      // Une route et non une action serveur : un essai peut durer, il bloquerait les autres boutons.
      const ok = await fetch("/api/admin/router/sync", {
        method: "POST",
        body: JSON.stringify({ routerId }),
      })
        .then(async (r) => r.ok && (await r.json()).ok === true)
        .catch(() => false);
      if (cancelled) return;
      if (!ok) {
        timer = window.setTimeout(check, RETRY_MS);
        return;
      }
      window.clearTimeout(slowTimer);
      if (onOnlineRef.current) onOnlineRef.current();
      else router.refresh();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(slowTimer);
    };
  }, [routerId, delayMs, router]);

  return (
    <div
      role="status"
      className="flex flex-col items-center gap-4 rounded-xl border border-line bg-paper px-4 py-8 text-center sm:px-6"
    >
      <FancyLoader variant="router-orbit" size="lg" color="brand" />
      <div className="max-w-md">
        <p className="text-base font-semibold text-ink">{routerName}{tr(" redémarre…")}</p>
        <p className="mt-1 text-sm text-ink-soft">
          {slow
            ? tr("C'est plus long que prévu. Vérifiez que le routeur est rebranché au courant et qu'il reçoit internet sur le port 1. La recherche continue.")
            : tr("Patientez une à trois minutes, le temps qu'il se rallume et se reconnecte. Si vous l'avez débranché, rebranchez-le. La page reprend toute seule.")}
        </p>
      </div>
    </div>
  );
}
