"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, RefreshCw } from "lucide-react";
import { refreshAllRouters } from "@/lib/mikrotik/actions";
import type { RouterDictionary } from "./router-row";

/** Le geste du quotidien : un seul appui, sans rien déplier. Le bouton rend
 *  lui-même compte ; seule une erreur ajoute une ligne. */
export default function SyncAllButton({ t }: { t: RouterDictionary["actions"] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<"done" | { error: string } | null>(null);
  const done = result === "done" && !pending;

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setResult(null);
            const res = await refreshAllRouters().catch(() => ({ error: t.syncFailed }));
            setResult("error" in res && res.error ? { error: res.error } : "done");
            router.refresh();
          })
        }
        className="btn btn-md btn-outline disabled:cursor-wait disabled:opacity-60"
      >
        {done ? (
          <Check aria-hidden="true" className="h-4 w-4 text-ok" />
        ) : (
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${pending ? "animate-spin motion-reduce:animate-none" : ""}`} />
        )}
        <span role="status">{pending ? t.syncing : done ? t.syncDone : t.sync}</span>
      </button>
      {result && result !== "done" && (
        <p role="alert" className="col-span-2 text-[13px] text-err sm:order-first">{result.error}</p>
      )}
    </>
  );
}
