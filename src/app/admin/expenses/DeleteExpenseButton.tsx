"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deleteExpense } from "@/lib/expenses/actions";

export default function DeleteExpenseButton({
  expenseId,
  title,
  confirmText,
}: {
  expenseId: string;
  title: string;
  confirmText: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(confirmText)) return;
        startTransition(async () => {
          await deleteExpense(expenseId);
          router.refresh();
        });
      }}
      className="btn btn-sm btn-ghost btn-icon text-ink-soft hover:text-err"
      aria-label={title}
    >
      <Trash2 aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}
