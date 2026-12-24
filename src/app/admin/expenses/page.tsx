import { eq, desc } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { expenses } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import AddExpenseModal from "./AddExpenseModal";
import DeleteExpenseButton from "./DeleteExpenseButton";
import ExpenseRow, { EXPENSE_CATEGORIES } from "./ExpenseRow";
import { getAdminDict } from "@/lib/i18n/admin";
import { getLocale } from "@/lib/i18n/server";

// Les dates sont saisies au jour et enregistrées à minuit UTC : les relire dans
// le même fuseau évite de les afficher la veille.
const ZONE = "Africa/Abidjan";
const monthKey = (date: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: ZONE, year: "numeric", month: "2-digit" }).format(date);

function formatFcfa(amount: number, locale: string) {
  return `${amount.toLocaleString(locale)} F`;
}

export default async function ExpensesPage() {
  const [session, locale, dict] = await Promise.all([getSession(), getLocale(), getAdminDict()]);
  const t = dict.finance.expenses;
  const db = getDb();

  const orgExpenses = session
    ? await db
        .select()
        .from(expenses)
        .where(eq(expenses.orgId, session.orgId))
        .orderBy(desc(expenses.expenseDate))
    : [];

  const sum = (rows: typeof orgExpenses) => rows.reduce((total, e) => total + e.amountCents, 0);
  const day = new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short" });
  const monthName = new Intl.DateTimeFormat(locale, { timeZone: ZONE, month: "long", year: "numeric" });
  // Déjà triées par date : les mois sortent du plus récent au plus ancien.
  const months = [...Map.groupBy(orgExpenses, (e) => monthKey(e.expenseDate))];
  const thisMonth = months.find(([key]) => key === monthKey(new Date()))?.[1] ?? [];
  const label = (value: string) => {
    const known = EXPENSE_CATEGORIES.find((c) => c.value === value);
    return known ? t.categories[known.key] : value;
  };

  return (
    <div className="mx-auto max-w-4xl animate-fade-in-up space-y-6 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{t.title}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t.description}</p>
        </div>
        <AddExpenseModal t={{ ...t.modal, categories: t.categories }} />
      </header>

      {/* Le mois en cours porte la page : c'est le chiffre qui bouge. */}
      <section className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 rounded-2xl bg-slate-deep p-5 text-white sm:p-6">
        <div>
          <p className="text-sm">{t.thisMonth}</p>
          <p className="mt-1 text-4xl font-semibold leading-none tracking-tight tabular-nums text-brand">{formatFcfa(sum(thisMonth), locale)}</p>
        </div>
        <p className="text-sm">
          {t.total} <span className="ml-1 font-semibold tabular-nums">{formatFcfa(sum(orgExpenses), locale)}</span>
        </p>
      </section>

      {months.length === 0 ? (
        <p className="rounded-xl border border-line bg-paper px-4 py-10 text-center text-sm font-medium text-ink">{t.empty}</p>
      ) : (
        months.map(([key, rows]) => (
          <section key={key}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-[15px] font-semibold text-ink first-letter:uppercase">{monthName.format(rows[0].expenseDate)}</h2>
              <p className="text-[13px] tabular-nums text-ink-soft">−{formatFcfa(sum(rows), locale)}</p>
            </div>
            <ul role="list" className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
              {rows.map((e) => (
                <ExpenseRow
                  key={e.id}
                  category={e.category}
                  label={label(e.category)}
                  detail={[day.format(e.expenseDate), e.note].filter(Boolean).join(" · ")}
                  amount={formatFcfa(e.amountCents, locale)}
                  action={
                    <DeleteExpenseButton
                      expenseId={e.id}
                      title={`${t.modal.delete} : ${label(e.category)}, ${day.format(e.expenseDate)}`}
                      confirmText={t.modal.deleteConfirm}
                    />
                  }
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
