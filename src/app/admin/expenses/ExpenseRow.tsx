import type { ReactNode } from "react";
import { Building2, HardDrive, Receipt, Users, Wifi, Wrench, Zap, type LucideIcon } from "lucide-react";

/** Clés enregistrées en base (françaises) → clé de traduction, icône, teinte.
 *  Teintes de la charte, SANS les couleurs d'état : une facture d'électricité
 *  n'est pas un avertissement. */
export const EXPENSE_CATEGORIES = [
  { value: "Internet / Bande passante", key: "bandwidth", icon: Wifi, tile: "bg-[var(--chart-2)] text-white" },
  { value: "Électricité", key: "electricity", icon: Zap, tile: "bg-brand text-ink" },
  { value: "Équipement", key: "equipment", icon: HardDrive, tile: "bg-slate-deep text-white" },
  { value: "Loyer", key: "rent", icon: Building2, tile: "bg-slate-deep-soft text-ink" },
  { value: "Salaires", key: "salaries", icon: Users, tile: "bg-brand-deep text-white" },
  { value: "Maintenance", key: "maintenance", icon: Wrench, tile: "bg-ink text-white" },
  { value: "Autre", key: "other", icon: Receipt, tile: "bg-line text-ink" },
] as const satisfies readonly { value: string; key: string; icon: LucideIcon; tile: string }[];

/**
 * Une dépense : quoi, quand, combien. La teinte est celle de la catégorie, ce
 * qui permet de repérer toutes les factures d'électricité d'un coup d'œil ; le
 * nom reste écrit à côté.
 */
export default function ExpenseRow({
  category,
  label,
  detail,
  amount,
  action,
}: {
  /** Valeur enregistrée ; une catégorie inconnue prend l'allure de « Autre ». */
  category: string;
  label: string;
  detail: string;
  amount: string;
  action?: ReactNode;
}) {
  const { icon: Icon, tile } =
    EXPENSE_CATEGORIES.find((c) => c.value === category) ?? EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
  return (
    <li className="flex items-center gap-3 py-3 pl-4 pr-2 md:pl-5 md:pr-3">
      <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tile}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-5 text-ink">{label}</p>
        <p className="text-[13px] leading-5 text-ink-soft [overflow-wrap:anywhere]">{detail}</p>
      </div>
      {/* Que des sorties sur cette page : les peindre en rouge ne distinguerait
          rien. Le signe suffit. */}
      <p className="shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums text-ink">−{amount}</p>
      {action}
    </li>
  );
}
