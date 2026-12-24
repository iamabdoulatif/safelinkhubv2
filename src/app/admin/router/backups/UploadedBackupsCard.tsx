"use client";

import { useRef, useState, useTransition, type ChangeEvent } from "react";
import { Loader2, ScanLine, Trash2, AlertTriangle } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { Field, Input, Select } from "@/components/ui/Field";
import {
  uploadRouterBackup,
  getOrgUploadedBackups,
  deleteUploadedBackup,
  scanUploadedBackupRestore,
  restoreUploadedBackup,
} from "@/lib/mikrotik/backup-upload-actions";
import { resetBinaryBackupRestoreConfirmation } from "@/lib/mikrotik/binary-backup-restore-guard";
import FilePicker from "./FilePicker";
import { formatSize, hardwareLabel } from "./backup-fleet";

type RouterRow = { id: string; name: string; status: string; model: string | null };
type Uploaded = {
  id: string;
  fileName: string;
  sizeBytes: number;
  encrypted: boolean;
  uploadedByName: string | null;
  createdAt: string;
};

type ScanPlan = {
  fileName: string;
  sizeBytes: number;
  encrypted: boolean;
  targetBoard: string;
  targetVersion: string;
  targetName: string;
};

function toRow(b: {
  id: string;
  fileName: string;
  sizeBytes: number;
  encrypted: boolean;
  uploadedByName: string | null;
  createdAt: string | Date;
}): Uploaded {
  return {
    id: b.id,
    fileName: b.fileName,
    sizeBytes: b.sizeBytes,
    encrypted: b.encrypted,
    uploadedByName: b.uploadedByName,
    createdAt: typeof b.createdAt === "string" ? b.createdAt : b.createdAt.toISOString(),
  };
}

export default function UploadedBackupsCard({
  routers,
  initialItems,
}: {
  routers: RouterRow[];
  initialItems: Uploaded[];
}) {
  const [items, setItems] = useState<Uploaded[]>(initialItems);
  const [uploading, startUpload] = useTransition();
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const online = routers.filter((r) => r.status === "online");

  async function refresh() {
    const list = await getOrgUploadedBackups();
    setItems(list.map(toRow));
  }

  function onUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr(null);
    const fd = new FormData();
    fd.append("file", file);
    startUpload(async () => {
      const res = await uploadRouterBackup(fd);
      if (fileRef.current) fileRef.current.value = "";
      if (res && "error" in res && res.error) {
        setUploadErr(res.error);
        return;
      }
      await refresh();
    });
  }

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm leading-6 text-ink-soft">
        Fichier obtenu avec <code className="rounded bg-clay px-1.5 py-0.5 text-ink">/system backup save</code>. Il remplace{" "}
        <strong className="font-semibold text-ink">toute</strong> la configuration, adresses MAC comprises : réservez-le au{" "}
        <strong className="font-semibold text-ink">même routeur physique</strong>. Pour un rechange, utilisez « Restaurer » sur la ligne
        du routeur, plus haut.
      </p>

      <FilePicker label="Choisir un fichier .backup" accept=".backup,application/octet-stream" onChange={onUpload} busy={uploading} inputRef={fileRef} />
      {uploadErr && (
        <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-ink">
          {uploadErr}
        </p>
      )}

      {items.length > 0 && (
        <ul role="list" className="space-y-3">
          {items.map((b) => (
            <UploadedRow key={b.id} backup={b} online={online} onChanged={refresh} />
          ))}
        </ul>
      )}
    </div>
  );
}

function UploadedRow({
  backup,
  online,
  onChanged,
}: {
  backup: Uploaded;
  online: RouterRow[];
  onChanged: () => Promise<void>;
}) {
  const [targetId, setTargetId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, start] = useTransition();
  const [scan, setScan] = useState<{ plan: ScanPlan; warnings: string[] } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; steps?: string[] } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sameDeviceConfirmed, setSameDeviceConfirmed] = useState(false);
  /* Version d'origine de la sauvegarde : le format binaire ne la porte pas de
     façon lisible, mais l'opérateur la connaît. Renseignée, le serveur la
     confronte à la version LUE sur le routeur au lieu de croire une case. */
  const [sourceVersion, setSourceVersion] = useState("");

  function resetConfirmation() {
    const next = resetBinaryBackupRestoreConfirmation();
    setConfirming(next.confirming);
    setSameDeviceConfirmed(next.sameDeviceConfirmed);
  }

  function doScan() {
    if (!targetId) return;
    setMsg(null);
    setScan(null);
    start(async () => {
      const res = await scanUploadedBackupRestore(backup.id, targetId);
      if (res && "success" in res && res.success && res.plan) {
        setScan({ plan: res.plan, warnings: res.warnings ?? [] });
      } else if (res && "error" in res && res.error) {
        setMsg({ ok: false, text: res.error });
      }
    });
  }

  function doRestore() {
    if (!targetId) return;
    setMsg(null);
    start(async () => {
      const res = await restoreUploadedBackup(backup.id, targetId, {
        backupPassword: password || undefined,
        sameDeviceConfirmed,
        sourceRouterOsVersion: sourceVersion.trim() || undefined,
      });
      resetConfirmation();
      if (res && "success" in res && res.success) {
        setMsg({ ok: true, text: res.summary ?? "Restauration lancée.", steps: res.nextSteps });
      } else if (res && "error" in res && res.error) {
        setMsg({ ok: false, text: res.error });
      }
    });
  }

  function doDelete() {
    if (!window.confirm(`Supprimer définitivement le fichier « ${backup.fileName} » ?`)) return;
    start(async () => {
      await deleteUploadedBackup(backup.id);
      await onChanged();
    });
  }

  return (
    <li className="rounded-xl border border-line">
      <div className="flex items-start gap-3 py-3 pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink [overflow-wrap:anywhere]">
            {backup.fileName}
            {backup.encrypted && <Badge tone="warn">Chiffré</Badge>}
          </p>
          <p className="mt-0.5 text-[13px] text-ink-soft">
            {formatSize(backup.sizeBytes)} · {new Date(backup.createdAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Abidjan" })}
            {backup.uploadedByName ? ` · ${backup.uploadedByName}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={doDelete}
          disabled={busy}
          aria-label={`Supprimer ${backup.fileName}`}
          className="btn btn-sm btn-ghost btn-icon text-ink-soft hover:text-err"
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-2">
        <Field id={`cible-${backup.id}`} label="Routeur (en ligne)">
          <Select
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              resetConfirmation();
              setScan(null);
              setMsg(null);
            }}
          >
            <option value="">Choisir…</option>
            {online.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.model ? ` (${hardwareLabel(r.model, null)})` : ""}
              </option>
            ))}
          </Select>
        </Field>
        {/* Champ TOUJOURS offert : la détection du chiffrement est une
            heuristique sur les premiers octets. Ne l'afficher que sur un
            fichier détecté chiffré rendait irrécupérable une sauvegarde
            protégée que l'heuristique avait lue comme claire. */}
        <Field id={`mdp-${backup.id}`} label={backup.encrypted ? "Mot de passe du fichier" : "Mot de passe, si le fichier est protégé"}>
          <Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:flex">
          <button type="button" onClick={doScan} disabled={busy || !targetId} className="btn btn-md btn-outline">
            {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <ScanLine aria-hidden="true" className="h-4 w-4" />}
            Simuler
          </button>
          <button
            type="button"
            onClick={() => {
              resetConfirmation();
              setConfirming(true);
            }}
            disabled={busy || !targetId}
            className="btn btn-md btn-secondary"
          >
            Restaurer…
          </button>
        </div>
      </div>

      {scan && (
        <div className="border-t border-line bg-clay p-4">
          <p className="text-sm font-semibold text-ink">
            {scan.plan.targetName} · {scan.plan.targetBoard} · RouterOS {scan.plan.targetVersion}
          </p>
          <ul className="mt-2 space-y-1.5">
            {scan.warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-2 text-[13px] leading-5 text-ink-soft">
                <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {confirming && (
        <div className="space-y-4 border-t border-line bg-warn-soft p-4">
          <p className="text-sm font-semibold text-ink">
            Toute la configuration de ce routeur sera remplacée, puis il redémarrera.
          </p>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm leading-6 text-ink">
            <input
              type="checkbox"
              checked={sameDeviceConfirmed}
              onChange={(event) => setSameDeviceConfirmed(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--slate-deep)]"
            />
            <span>
              Je confirme qu’il s’agit du <strong className="font-semibold">même routeur physique</strong> : le fichier restaure aussi
              ses adresses MAC et son identité.
            </span>
          </label>

          {/* La version n'a PAS à être identique : une sauvegarde plus ANCIENNE
              se restaure sur un routeur à jour, RouterOS migre la configuration.
              Renseignée ici, elle est confrontée à la version lue en direct sur
              le routeur — seul le sens interdit est bloqué. */}
          <Field
            id={`version-${backup.id}`}
            label="Version RouterOS d’origine (facultatif)"
            hint="Une version plus ancienne se restaure sur un routeur à jour. L’inverse, ou le passage de v6 à v7, est refusé."
          >
            <Input inputMode="decimal" value={sourceVersion} onChange={(event) => setSourceVersion(event.target.value)} placeholder="7.8" className="sm:w-40" />
          </Field>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button type="button" onClick={resetConfirmation} disabled={busy} className="btn btn-md btn-outline">
              Annuler
            </button>
            <button type="button" onClick={doRestore} disabled={busy || !sameDeviceConfirmed} className="btn btn-md btn-destructive">
              {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Tout remplacer
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div role="status" className={`rounded-b-xl border-t border-line p-4 text-sm text-ink ${msg.ok ? "bg-ok-soft" : "bg-err-soft"}`}>
          <p className="font-medium">{msg.text}</p>
          {msg.steps && (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-ink-soft">
              {msg.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}
