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
import { useTr } from "@/lib/i18n/phrases/client";

type Notice = { ok: boolean; text: string } | null;

/** Les gestes du quotidien. Le redémarrage coupe les clients : il se confirme. */
export default function HeaderActions({ routerId, routerName, online, canManage }: { routerId: string; routerName: string; online: boolean; canManage: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const [rebooting, setRebooting] = useState(false);
  const [rebootError, setRebootError] = useState<string | null>(null);
  const [compteAdmin, setCompteAdmin] = useState(false);
  const backup = useRouterBackup(routerId, () => {
    setNotice({ ok: true, text: tr("Sauvegarde enregistrée.") });
    router.refresh();
  });
  const busy = pending || backup.running;

  function speedTest() {
    setNotice(null);
    start(async () => {
      const res = await speedTestRouter(routerId).catch(() => ({ error: tr("Le test a échoué. Réessayez.") }));
      setNotice("error" in res && res.error ? { ok: false, text: plainError(res.error) } : { ok: true, text: ("summary" in res && res.summary) || tr("Test de débit terminé.") });
    });
  }

  function reboot(admin?: { username: string; password: string }) {
    setRebootError(null);
    start(async () => {
      const res: Awaited<ReturnType<typeof rebootRouterNow>> = await rebootRouterNow(routerId, admin).catch(() => ({ error: tr("Réponse perdue. Regardez l’état du routeur avant de recommencer.") }));
      setCompteAdmin(Boolean(res.needsAdmin));
      if (res.error) return setRebootError(res.error);
      setRebooting(false);
      setNotice({ ok: true, text: tr("Redémarrage lancé. Le WiFi revient dans 2 à 5 minutes.") });
      router.refresh();
    });
  }

  const message = backup.error !== null ? { ok: false, text: plainError(backup.error || null) } : notice;
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button className="max-sm:col-span-2" onClick={() => openRouterTab("diagnostic")}>
          <Stethoscope aria-hidden="true" className="h-4 w-4" />
          {tr("Diagnostiquer")}
        </Button>
        {canManage && <>
        <Link href={`/admin/atelier/assistant?router=${routerId}`} className={buttonClass({ variant: "outline" })}>
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
          {tr("Configurer")}
        </Link>
        <Button variant="outline" disabled={!online || busy} aria-busy={backup.running} onClick={() => { setNotice(null); void backup.save(); }}>
          {backup.running ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <DatabaseBackup aria-hidden="true" className="h-4 w-4" />}
          {backup.running ? tr("Copie en cours") : tr("Sauvegarder")}
        </Button>
        <Button variant="outline" disabled={!online || busy} title={tr("Télécharge environ 40 Mo sur le routeur, jusqu’à une minute")} onClick={speedTest}>
          {pending && !rebooting ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Activity aria-hidden="true" className="h-4 w-4" />}
          {pending && !rebooting ? tr("Test en cours") : tr("Tester le débit")}
        </Button>
        <Button variant="outline" disabled={!online || busy} onClick={() => { setRebootError(null); setCompteAdmin(false); setRebooting(true); }}>
          <Power aria-hidden="true" className="h-4 w-4" />
          {tr("Redémarrer")}
        </Button>
        </>}
      </div>
      <div aria-live="polite">
        {message && <p role={message.ok ? undefined : "alert"} className={`max-w-xl text-sm font-medium ${message.ok ? "text-ok" : "text-err"}`}>{tr(message.text)}</p>}
      </div>
      {rebooting && <RouterDangerDialog action="reboot" routerName={routerName} pending={pending} error={rebootError} onAdmin={compteAdmin ? reboot : undefined} onConfirm={() => reboot()} onClose={() => setRebooting(false)} />}
    </div>
  );
}
