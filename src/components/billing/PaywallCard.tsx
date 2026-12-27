"use client";

import Link from "next/link";
import { ArrowRight, Lock, Wallet } from "lucide-react";
import { useTr } from "@/lib/i18n/phrases/client";

function fcfa(cents: number) {
  return `${cents.toLocaleString("fr-FR")} XOF`;
}

/**
 * Shown wherever the org's one free auto-setup trial is already spent and
 * a feature now needs to be paid from the wallet — see
 * lib/billing/auto-setup-pricing.ts. Payment gateways (mobile money, card
 * via Genius Pay) aren't wired in yet, so the only working path today is
 * the manual wallet top-up on /admin/billing; that's stated plainly here
 * rather than offering buttons that don't do anything.
 */
export default function PaywallCard({
  title,
  description,
  feeCents,
  walletBalanceCents,
  sufficientBalance,
}: {
  title: string;
  description: string;
  feeCents: number;
  walletBalanceCents: number;
  sufficientBalance: boolean;
}) {
  const tr = useTr();
  return (
    <div className="animate-fade-slide-up overflow-hidden rounded-xl border border-warn bg-clay p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-clay text-warn">
          <Lock className="h-4.5 w-4.5" />
        </span>
        <div>
          <h3 className="font-semibold text-ink">{title}</h3>
          <p className="text-xs text-ink-soft">{description}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-lg bg-paper px-3 py-2.5 ring-1 ring-line-soft">
          <p className="text-xs text-ink-soft">{tr("Frais unique")}</p>
          <p className="mt-0.5 font-semibold text-ink">{fcfa(feeCents)}</p>
        </div>
        <div className="rounded-lg bg-paper px-3 py-2.5 ring-1 ring-line-soft">
          <p className="text-xs text-ink-soft">{tr("Solde portefeuille")}</p>
          <p
            className={`mt-0.5 font-semibold ${sufficientBalance ? "text-ok" : "text-err"}`}
          >
            {fcfa(walletBalanceCents)}
          </p>
        </div>
      </div>

      {sufficientBalance ? (
        <p className="mt-4 flex items-center gap-1.5 rounded-lg bg-clay px-3 py-2.5 text-xs font-medium text-ok">
          <Wallet className="h-3.5 w-3.5" />
          {tr("Solde suffisant — ce montant sera débité au lancement de l'auto-setup.")}
        </p>
      ) : (
        <>
          <Link
            href="/admin/billing"
            className="btn btn-md btn-secondary group mt-4 flex items-center justify-center gap-2"
          >
            <Wallet className="h-4 w-4" />
            {tr("Recharger mon portefeuille")}
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <p className="mt-2 text-center text-xs text-ink-soft">
            {tr("Mobile money / carte (Genius Pay) — bientôt disponible directement ici.")}
          </p>
        </>
      )}
    </div>
  );
}
