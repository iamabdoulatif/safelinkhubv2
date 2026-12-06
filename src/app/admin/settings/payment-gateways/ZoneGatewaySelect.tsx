"use client";

import { useState, useTransition } from "react";
import { Select } from "@/components/ui/Field";
import { setRouterPortalGateway } from "@/lib/portal/router-gateway-actions";

export type ZoneGatewayOption = { value: string; label: string };

/** Sélecteur de passerelle d'une zone : enregistre dès qu'on change. */
export default function ZoneGatewaySelect({
  routerId,
  routerName,
  value,
  options,
}: {
  routerId: string;
  routerName: string;
  value: string;
  options: ZoneGatewayOption[];
}) {
  const [current, setCurrent] = useState(value);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const onChange = (next: string) => {
    const prev = current;
    setCurrent(next);
    setMsg(null);
    start(async () => {
      const res = await setRouterPortalGateway(routerId, next);
      if ("error" in res) {
        setCurrent(prev);
        setMsg({ ok: false, text: res.error });
      } else {
        setMsg({ ok: true, text: "Enregistré" });
      }
    });
  };

  return (
    <div className="flex items-center gap-3">
      <Select
        aria-label={`Passerelle de paiement de la zone ${routerName}`}
        value={current}
        disabled={pending}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-xs"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      <span aria-live="polite" className={`text-xs ${msg?.ok === false ? "text-err" : "text-ok"}`}>
        {pending ? "…" : msg?.text}
      </span>
    </div>
  );
}
