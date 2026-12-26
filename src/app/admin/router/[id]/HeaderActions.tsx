"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, DatabaseBackup, Loader2, Power, SlidersHorizontal, Stethoscope } from "lucide-react";
import Button, { buttonClass } from "@/components/ui/Button";
import { plainError } from "@/lib/atelier/assistant";
import { rebootRouterNow, speedTestRouter } from "@/lib/mikrotik/actions";
import { useRouterBackup } from "@/lib/mikrotik/use-router-backup";
import RouterDangerDialog from "../RouterDangerDialog";
import { openRouterTab } from "./RouterDetailTabs";

type Notice = { ok: boolean; text: string } | null;

/** Les gestes du quotidien. Le redémarrage coupe les clients : il se confirme. */
export default function HeaderActions({ routerId, routerName, online, canManage }: { routerId: string; routerName: string; online: boolean; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const [rebooting, setRebooting] = useState(false);
  const [rebootError, setRebootError] = useState<string | null>(null);
  const backup = useRouterBackup(routerId, () => {
    setNotice({ ok: true, text: "Sauvegarde enregistrée." });
    router.refresh();
  });
  const busy = pending || backup.running;

  function speedTest() {
    setNotice(null);
    start(async () => {
      const res = await speedTestRouter(routerId).catch(() => ({ error: "Le test a échoué. Réessayez." }));
      setNotice("error" in res && res.error ? { ok: false, text: plainError(res.error) } : { ok: true, text: ("summary" in res && res.summary) || "Test de débit terminé." });
    });
  }

  function reboot() {
    setRebootError(null);
    start(async () => {
      const res = await rebootRouterNow(routerId).catch(() => ({ error: "Réponse perdue. Regardez l’état du routeur avant de recommencer." }));
      if (res && "error" in res && res.error) return setRebootError(res.error);
      setRebooting(false);
      setNotice({ ok: true, text: "Redémarrage lancé. Le WiFi revient dans 2 à 5 minutes." });
      router.refresh();
    });
  }

  const message = backup.error !== null ? { ok: false, text: plainError(backup.error || null) } : notice;
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button className="max-sm:col-span-2" onClick={() => openRouterTab("diagnostic")}>
          <Stethoscope aria-hidden="true" className="h-4 w-4" />
          Diagnostiquer
        </Button>
        {canManage && <>
        <Link href={`/admin/atelier/assistant?router=${routerId}`} className={buttonClass({ variant: "outline" })}>
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
          Configurer
        </Link>
        <Button variant="outline" disabled={!online || busy} aria-busy={backup.running} onClick={() => { setNotice(null); void backup.save(); }}>
          {backup.running ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <DatabaseBackup aria-hidden="true" className="h-4 w-4" />}
          {backup.running ? "Copie en cours" : "Sauvegarder"}
        </Button>
        <Button variant="outline" disabled={!online || busy} title="Télécharge environ 40 Mo sur le routeur, jusqu’à une minute" onClick={speedTest}>
          {pending && !rebooting ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Activity aria-hidden="true" className="h-4 w-4" />}
          {pending && !rebooting ? "Test en cours" : "Tester le débit"}
        </Button>
        <Button variant="outline" disabled={!online || busy} onClick={() => { setRebootError(null); setRebooting(true); }}>
          <Power aria-hidden="true" className="h-4 w-4" />
          Redémarrer
        </Button>
        </>}
      </div>
      <div aria-live="polite">
        {message && <p role={message.ok ? undefined : "alert"} className={`max-w-xl text-sm font-medium ${message.ok ? "text-ok" : "text-err"}`}>{message.text}</p>}
      </div>
      {rebooting && <RouterDangerDialog action="reboot" routerName={routerName} pending={pending} error={rebootError} onConfirm={reboot} onClose={() => setRebooting(false)} />}
    </div>
  );
}
