"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { createExpense } from "@/lib/expenses/actions";
import type { AdminDictionary } from "@/lib/i18n/admin";
import { Field, Input, Select } from "@/components/ui/Field";
import Sheet from "@/components/ui/Sheet";
import { EXPENSE_CATEGORIES } from "./ExpenseRow";

type ExpenseCopy = AdminDictionary["finance"]["expenses"];

export default function AddExpenseModal({ t }: { t: ExpenseCopy["modal"] & Pick<ExpenseCopy, "categories"> }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(createExpense, undefined);

  // Close the modal the moment the action succeeds — adjusted during render
  // (the React-recommended alternative to setState-in-effect) by tracking
  // the previous action result and reacting only when it actually changes.
  const [prevState, setPrevState] = useState(state);
  if (state !== prevState) {
    setPrevState(state);
    if (state?.success) setOpen(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="btn btn-md btn-primary">
        <Plus aria-hidden="true" className="h-4 w-4" />
        {t.open}
      </button>

      {open && (
        <Sheet
          label={t.title}
          onClose={() => setOpen(false)}
          header={<h2 className="text-base font-semibold text-ink">{t.title}</h2>}
        >
          <form action={formAction} className="space-y-5">
            {state?.error && (
              <p role="alert" className="rounded-lg bg-err-soft px-3 py-2 text-sm text-ink">
                {state.error}
              </p>
            )}
            <Field id="expense-amount" label={t.amount}>
              <Input name="amount" type="number" inputMode="numeric" min={1} required placeholder="10000" />
            </Field>
            <Field id="expense-category" label={t.category}>
              <Select name="category" required>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.value}>
                    {t.categories[c.key]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="expense-date" label={t.date}>
              <Input name="expenseDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            </Field>
            <Field id="expense-note" label={t.note}>
              <Input name="note" placeholder={t.notePlaceholder} />
            </Field>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" onClick={() => setOpen(false)} className="btn btn-md btn-outline">
                {t.cancel}
              </button>
              <button type="submit" disabled={pending} className="btn btn-md btn-primary">
                {pending ? t.pending : t.submit}
              </button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}
