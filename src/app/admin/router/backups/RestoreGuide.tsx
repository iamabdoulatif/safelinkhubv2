"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, LifeBuoy } from "lucide-react";
import Sheet from "@/components/ui/Sheet";

/**
 * Guide de remplacement d'un MikroTik. Derrière un bouton : l'admin qui vient
 * juste sauvegarder n'en a pas besoin, mais celui dont le routeur vient de
 * mourir le cherche — et l'ordre des étapes n'est pas devinable (l'auto-setup
 * DOIT précéder la restauration, sinon les tickets n'ont nulle part où aller).
 */
const STEPS: { title: string; body: string; link?: { href: string; label: string } }[] = [
  {
    title: "Branchez le rechange et liez-le",
    body: "Il doit apparaître « en ligne » avant d’aller plus loin : la restauration passe par le même tunnel que le reste.",
    link: { href: "/admin/router", label: "Ouvrir Routeurs" },
  },
  {
    title: "Lancez l’auto-setup sur le rechange",
    body: "Il crée le hotspot, les adresses et installe MikHmon sur le support adapté au modèle. Sans hotspot, la restauration refuse de démarrer.",
    link: { href: "/admin/settings/router-setup", label: "Configurer le routeur" },
  },
  {
    title: "Scannez",
    body: "Ici, sur la ligne de l’ancien routeur : Restaurer, choisissez le rechange, puis Scanner. Rien n’est écrit. Vous voyez ce qui sera repris, adapté ou bloqué ; réglez les blocages d’abord.",
  },
  {
    title: "Simulez",
    body: "Simuler compte ce qui serait créé, toujours sans rien écrire : tickets, profils, expirations, recettes MikHmon, walled-garden. Vérifiez le nombre de tickets.",
  },
  {
    title: "Restaurez",
    body: "Le rechange prend le nom, le SSID et le portail de l’ancien, puis ses profils, ses tickets et ses recettes. Comptez plusieurs minutes pour 5 000 tickets : RouterOS les crée un par un. Vous pouvez quitter la page.",
  },
  {
    title: "Vérifiez sur place",
    body: "Le SSID réapparaît, le portail montre les bons prix, un ticket déjà vendu passe avec sa date d’origine, et MikHmon affiche les recettes du mois. Si le portail montre la page RouterOS par défaut, réinstallez-le.",
    link: { href: "/admin/settings/captive-templates", label: "Portails captifs" },
  },
];

export default function RestoreGuide() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="btn btn-md btn-outline">
        <LifeBuoy aria-hidden="true" className="h-4 w-4" />
        Remplacer un routeur
      </button>

      {open && (
        <Sheet
          label="Remplacer un routeur en panne"
          onClose={() => setOpen(false)}
          header={
            <>
              <h2 className="text-base font-semibold text-ink">Remplacer un routeur en panne</h2>
              <p className="text-[13px] text-ink-soft">Six étapes, dans cet ordre</p>
            </>
          }
        >
          <ol className="space-y-6">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3.5">
                <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-[13px] font-bold tabular-nums text-ink">
                  {index + 1}
                </span>
                <div className="min-w-0 pt-0.5">
                  <h3 className="text-[15px] font-semibold text-ink">{step.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-ink-soft">{step.body}</p>
                  {step.link && (
                    <Link href={step.link.href} className="mt-1 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-deep hover:underline">
                      {step.link.label}
                      <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </>
  );
}
