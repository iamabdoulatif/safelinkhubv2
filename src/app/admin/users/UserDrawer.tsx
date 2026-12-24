"use client";

import Link from "next/link";
import { roleLabel } from "@/lib/auth/roles";
import { Check, ChevronRight, Copy, Mail, MessageCircle } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import VpnQuotaForm, { type QuotaRouter } from "./VpnQuotaForm";
import type { UserControlRow } from "./users-control-center";
import { userMonogram } from "./users-register";
import { expiryHint } from "./user-expiry";

const longDate = (value: string) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(value));

/* Même barre de touches que les accès d'un routeur (Accès distant). */
const contactItem =
  "flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-[13px] font-medium text-ink first:rounded-l-xl last:rounded-r-xl hover:bg-clay focus-visible:-outline-offset-2";

/**
 * Tiroir de détail d'un utilisateur.
 *
 * Une liste sert à TROUVER, un tiroir sert à AGIR. Tout ce qui agit vit donc
 * ici, pour un seul utilisateur à la fois : d'abord le joindre, puis lui
 * donner un accès. Le reste (organisation, rôle, inscription) se lit entre les
 * deux.
 */
export default function UserDrawer({
  row,
  superadmin,
  routers,
  organizationHref,
  copied,
  copyError,
  onCopyEmail,
  onClose,
}: {
  row: UserControlRow;
  superadmin: boolean;
  /* Routeurs de l'organisation de cet utilisateur — portée possible du quota. */
  routers: QuotaRouter[];
  /** Page de son organisation (membres et routeurs), si elle est accessible. */
  organizationHref: string | null;
  copied: boolean;
  copyError?: string | null;
  onCopyEmail: () => void;
  onClose: () => void;
}) {
  const expiry = expiryHint(row.quotaExpiresAt);
  const attention = expiry.tone === "urgent" || expiry.tone === "over";

  return (
    <Sheet
      label={`Détail de ${row.name}`}
      onClose={onClose}
      header={
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-line-soft text-sm font-semibold text-ink"
          >
            {userMonogram(row.name)}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-6 tracking-tight text-ink [overflow-wrap:anywhere]">{row.name}</h2>
            <p className="text-sm text-ink-soft [overflow-wrap:anywhere]">{row.email}</p>
          </div>
        </div>
      }
    >
      <div className="flex divide-x divide-line rounded-xl border border-line">
        {row.whatsapp && (
          <a href={`https://wa.me/${row.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className={contactItem}>
            <MessageCircle className="h-5 w-5 text-brand-deep" aria-hidden="true" />
            WhatsApp
          </a>
        )}
        <a href={`mailto:${row.email}`} className={contactItem}>
          <Mail className="h-5 w-5 text-ink-soft" aria-hidden="true" />
          E-mail
        </a>
        <button type="button" onClick={onCopyEmail} className={contactItem}>
          {copied ? <Check className="h-5 w-5 text-ok" aria-hidden="true" /> : <Copy className="h-5 w-5 text-ink-soft" aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copié" : "Copier l’e-mail"}</span>
        </button>
      </div>
      {copyError && (
        <p role="alert" className="mt-3 rounded-lg bg-err-soft px-3 py-2 text-sm text-err">{copyError}</p>
      )}

      <dl className="mt-5 divide-y divide-line-soft text-sm">
        <Detail label="Organisation">
          {organizationHref ? (
            <Link href={organizationHref} className="inline-flex items-center gap-1 text-brand-deep hover:underline">
              {row.orgName}
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          ) : (
            row.orgName
          )}
        </Detail>
        <Detail label="Rôle">{roleLabel(row.role)}</Detail>
        {row.whatsapp && <Detail label="WhatsApp">{row.whatsapp}</Detail>}
        <Detail label="Inscrit le">{longDate(row.createdAt)}</Detail>
        <Detail label="Accès VPN">
          {row.quotaLabel}
          {expiry.label && (
            <span className={`block text-[13px] ${attention ? "text-err" : "font-normal text-ink-soft"}`}>{expiry.label}</span>
          )}
        </Detail>
      </dl>

      {superadmin && (
        <section className="mt-5 border-t border-line pt-5">
          <h3 className="text-base font-semibold text-ink">Changer l’accès VPN</h3>
          <VpnQuotaForm userId={row.id} routers={routers} />
        </section>
      )}
    </Sheet>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-ink-soft">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
