"use client";

import { MessageCircle } from "lucide-react";
import { roleLabel } from "@/lib/auth/roles";
import { expiryHint } from "./user-expiry";
import { orgDisplayName, quotaShortLabel } from "./user-labels";
import { userMonogram } from "./users-register";
import type { UserControlRow } from "./users-control-center";

/** Colonnes partagées avec l'en-tête de la liste. */
export function directoryColumns(superadmin: boolean) {
  return superadmin
    ? "lg:grid-cols-[2.25rem_minmax(0,1.4fr)_minmax(0,1fr)_8rem_minmax(0,0.9fr)]"
    : "lg:grid-cols-[2.25rem_minmax(0,1fr)_10rem]";
}

/* Séparateur de la ligne de synthèse du téléphone ; sur grand écran ces mêmes
   éléments deviennent des colonnes. */
const Dot = () => <span aria-hidden="true" className="lg:hidden">·</span>;

export default function UsersDirectoryRow({
  row,
  superadmin,
  now,
  onOpen,
}: {
  row: UserControlRow;
  superadmin: boolean;
  now: Date;
  onOpen: () => void;
}) {
  const expiry = expiryHint(row.quotaExpiresAt, now);
  const attention = expiry.tone === "urgent" || expiry.tone === "over";
  const quota = quotaShortLabel(row.quotaCategory);
  const org = orgDisplayName(row.orgName, row.name);
  return (
    <li className="flex items-center hover:bg-clay">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Ouvrir le détail de ${row.name}, ${row.email}, ${roleLabel(row.role)}${superadmin ? `, ${row.orgName}, ${quota || "Par défaut"}${expiry.label ? `, ${expiry.label}` : ""}` : ""}`}
        className={`grid min-w-0 flex-1 cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-x-3 py-3 pl-4 text-left focus-visible:-outline-offset-2 lg:items-center lg:gap-x-4 lg:py-2.5 lg:pl-5 ${directoryColumns(superadmin)}`}
      >
        <span
          aria-hidden="true"
          className="row-span-2 mt-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-line-soft text-xs font-semibold text-ink lg:row-span-1 lg:mt-0"
        >
          {userMonogram(row.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium leading-5 text-ink" title={row.name}>
            {row.name}
          </span>
          <span className="block truncate text-[13px] leading-5 text-ink-soft" title={row.email}>
            {row.email}
          </span>
        </span>
        {/* Téléphone : une seule ligne, l'organisation cède la première. */}
        <span className="col-start-2 flex min-w-0 items-center gap-x-1.5 whitespace-nowrap text-[13px] leading-5 text-ink-soft lg:contents">
          {superadmin && (
            <span className={`min-w-0 truncate lg:text-sm ${org ? "lg:text-ink" : "max-lg:hidden"}`} title={row.orgName}>
              {org || "À son nom"}
            </span>
          )}
          {superadmin && org && <Dot />}
          <span className={row.role === "superadmin" ? "w-fit shrink-0 rounded-md bg-slate-deep px-1.5 text-xs font-medium leading-5 text-white" : "shrink-0"}>
            {roleLabel(row.role)}
          </span>
          {superadmin && (quota || expiry.label) && <Dot />}
          {superadmin && (
            <span className={`min-w-0 shrink-0 lg:shrink lg:text-sm ${quota ? "lg:text-ink" : "max-lg:hidden"}`}>
              {/* « expire dans 5 j » dit déjà « gratuit » : sur téléphone,
                  l'échéance remplace le mot au lieu de le suivre. */}
              <span className={expiry.label ? "max-lg:hidden" : ""}>{quota || "Par défaut"}</span>
              {expiry.label && (
                <span className={`lg:block lg:text-[13px] ${attention ? "font-medium text-err" : "text-ink-soft"}`}>
                  {expiry.label}
                </span>
              )}
            </span>
          )}
        </span>
      </button>
      {row.whatsapp ? (
        <a
          href={`https://wa.me/${row.whatsapp.replace(/\D/g, "")}`}
          target="_blank"
          rel="noopener noreferrer"
          title={row.whatsapp}
          aria-label={`Écrire à ${row.name} sur WhatsApp`}
          className="mx-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-brand-deep hover:bg-line-soft lg:mx-3"
        >
          <MessageCircle aria-hidden="true" className="h-5 w-5" />
        </a>
      ) : (
        <span className="w-4 shrink-0 lg:w-[4.25rem]" />
      )}
    </li>
  );
}
