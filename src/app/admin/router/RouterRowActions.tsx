"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, MoreVertical, Pencil, Power, X } from "lucide-react";
import { deleteRouter, rebootRouterNow, renameRouter, repairRouterTicketDates, resetRouterDevice } from "@/lib/mikrotik/actions";
import { ActionFeedback, type ActionMessage } from "./FleetActionRow";
import RouterDangerDialog from "./RouterDangerDialog";
import RouterLockButton from "@/components/RouterLockButton";
import type { ActionDestructive } from "@/lib/mikrotik/action-destructive";
import type { RouterDictionary } from "./RoutersTable";

/* Le nom du routeur descend jusqu'ici : la confirmation se fait depuis UNE
   LIGNE parmi d'autres, elle doit dire laquelle. */
type PendingAction = null | ActionDestructive;

export default function RouterRowActions({
  routerId,
  routerName,
  t,
  canLock = false,
  locked = false,
}: {
  routerId: string;
  routerName: string;
  t: RouterDictionary["actions"];
  /* Superadmin : le kill-switch est RECUEILLI ici plutôt que posé en bouton
     rouge dans la ligne. Il coupe tous les ports d'un client — le sortir du
     flux de lecture évite le clic de travers, sans rien retirer. */
  canLock?: boolean;
  locked?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<PendingAction>(null);
  const [compteAdmin, setCompteAdmin] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /* Réparation des dates : jusqu'à une minute. Le menu se ferme, le compte
     rendu attend en bas de l'écran, au nom du routeur. */
  const [repair, setRepair] = useState<"busy" | ActionMessage | null>(null);
  /* Renommage SUR PLACE : le menu devient un petit formulaire. Pas de dialogue —
     un nom n'est pas une action destructive, il n'a pas à interrompre. */
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(routerName);
  const [renamePending, setRenamePending] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  /* Position du menu, mesurée sur le bouton. Voir le portail plus bas. */
  const [ancre, setAncre] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); bouton.current?.focus(); }
    };
    const onScroll = (e: Event) => {
      if (!popup.current?.contains(e.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !popup.current || !bouton.current) return;
    const button = bouton.current.getBoundingClientRect();
    const height = popup.current.getBoundingClientRect().height;
    const top = button.bottom + 6 + height <= window.innerHeight - 8
      ? button.bottom + 6
      : Math.max(8, button.top - height - 6);
    const right = Math.max(8, Math.min(window.innerWidth - button.right, window.innerWidth - Math.min(256, window.innerWidth - 16) - 8));
    setAncre({ top, right });
  }, [open, renaming, renameError]);

  async function submitRename() {
    const name = draft.trim();
    if (renamePending) return;
    if (name === routerName) {
      setRenaming(false);
      setOpen(false);
      return;
    }
    setRenamePending(true);
    setRenameError(null);
    const result = await renameRouter(routerId, name);
    setRenamePending(false);
    if ("error" in result && result.error) {
      setRenameError(result.error);
      return;
    }
    setRenaming(false);
    setOpen(false);
    setNotice(`${routerName} → ${name}`);
    router.refresh();
  }

  async function repairDates() {
    setOpen(false);
    setRepair("busy");
    const res = await repairRouterTicketDates(routerId).catch(() => ({
      error: "Réponse perdue. Relancez : ce qui est déjà réparé le reste.",
    }));
    setRepair("error" in res ? { kind: "err", text: res.error } : { kind: "ok", text: res.summary });
    router.refresh();
  }

  async function handleConfirm(admin?: { username: string; password: string }) {
    setPending(true);
    setError(null);
    const agir = confirming === "reboot" ? rebootRouterNow(routerId, admin) : confirming === "reset" ? resetRouterDevice(routerId) : deleteRouter(routerId);
    const result: { error?: string; message?: string; summary?: string; needsAdmin?: boolean } | undefined = await agir.catch(() => ({ error: "Réponse perdue. Regardez l'état du routeur avant de recommencer." }));
    setPending(false);
    setCompteAdmin(Boolean(result?.needsAdmin));
    if (result?.error) {
      setError(result.error);
      return;
    }
    setConfirming(null);
    /* Le message de retour n'est plus jeté dans un `alert()` : il s'affiche
       dans la ligne, où l'exploitant regarde déjà. */
    const retour = result?.message ?? result?.summary;
    if (retour) setNotice(retour);
    router.refresh();
  }

  return (
    <div ref={menuRef} className="relative flex items-center justify-end gap-2">
      {notice && <span className="text-xs text-ok">{notice}</span>}
      {error && !confirming && <span className="text-xs text-err">{error}</span>}
      <button
        type="button"
        ref={bouton}
        onClick={() => {
          const r = bouton.current?.getBoundingClientRect();
          if (r) setAncre({ top: r.bottom + 6, right: window.innerWidth - r.right });
          // Un menu rouvert repart sur la liste, jamais sur un formulaire à moitié rempli.
          setRenaming(false);
          setRenameError(null);
          setOpen((o) => !o);
        }}
        className="flex h-11 w-11 items-center justify-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
        title={t.more}
        aria-label={t.more}
        aria-expanded={open}
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {/* LE MENU EST RENDU DANS UN PORTAIL.
          Le tableau porte `overflow-x-auto` pour défiler sur petit écran, ce
          qui ROGNAIT le menu : il sortait tronqué au bord du tableau. Un
          `position: fixed` ne suffirait pas — les cartes de cette page portent
          une animation `transform`, qui recrée un bloc conteneur et ramène le
          fixed au comportement d'un absolute. Le portail sort du sujet une
          bonne fois, et la position est mesurée sur le bouton. */}
      {open && ancre && createPortal(
        <div
          ref={popup}
          className="fixed z-50 max-h-[calc(100dvh-16px)] w-64 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-paper py-1 shadow-menu"
          style={{ top: ancre.top, right: ancre.right }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {renaming ? (
            <form
              className="px-3 py-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitRename();
              }}
            >
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-soft">
                {t.rename}
              </label>
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setRenaming(false);
                    setRenameError(null);
                  }
                }}
                maxLength={64}
                disabled={renamePending}
                className="mt-1.5 w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm text-ink outline-none focus:border-ink disabled:opacity-60"
              />
              <p className="mt-1.5 text-xs leading-4 text-ink-soft">{t.renameHint}</p>
              {renameError && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-err">
                  {renameError}
                </p>
              )}
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={renamePending}
                  onClick={() => {
                    setRenaming(false);
                    setRenameError(null);
                    setDraft(routerName);
                  }}
                  className="rounded-lg border border-line bg-paper px-2.5 py-1 text-xs font-bold text-ink hover:bg-clay disabled:opacity-60"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={renamePending || draft.trim().length < 2}
                  className="btn btn-sm btn-primary inline-flex items-center gap-1.5"
                >
                  {renamePending ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  {t.renameSave}
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraft(routerName);
                  setRenameError(null);
                  setRenaming(true);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-clay"
              >
                <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                {t.rename}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setConfirming("reboot");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-clay"
              >
                <Power aria-hidden="true" className="h-3.5 w-3.5" />
                {t.reboot}
              </button>
              <button
                type="button"
                disabled={repair === "busy"}
                onClick={() => void repairDates()}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-clay disabled:opacity-60"
              >
                <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
                {repair === "busy" ? t.ticketExpiryBusy : t.ticketExpiry}
              </button>
              {canLock && (
                <div className="border-b border-line-soft pb-1">
                  <RouterLockButton routerId={routerId} locked={locked} variant="menu" />
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setConfirming("reset");
                }}
                className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-clay"
              >
                {t.reset}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setConfirming("delete");
                }}
                className="block w-full px-3 py-2 text-left text-sm text-err hover:bg-err-soft"
              >
                {t.remove}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
      {repair && createPortal(
        <div
          role="status"
          className="theme-slate fixed inset-x-4 bottom-4 z-50 rounded-xl border border-line bg-paper p-4 text-ink shadow-modal sm:right-auto sm:w-96"
        >
          <div className="flex items-start gap-3">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{routerName}</p>
            {repair !== "busy" && (
              <button
                type="button"
                onClick={() => setRepair(null)}
                aria-label="Fermer"
                className="-m-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </div>
          {repair === "busy" ? (
            <p className="mt-1 flex items-center gap-2 text-[13px] text-ink-soft">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> {t.ticketExpiryBusy}
            </p>
          ) : (
            <ActionFeedback message={repair} />
          )}
        </div>,
        document.body,
      )}
      {confirming && (
        <RouterDangerDialog
          action={confirming}
          routerName={routerName}
          pending={pending}
          error={error}
          onAdmin={compteAdmin ? handleConfirm : undefined}
          onConfirm={() => handleConfirm()}
          onClose={() => {
            setConfirming(null);
            setCompteAdmin(false);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
