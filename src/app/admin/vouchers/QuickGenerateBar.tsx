"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, Loader2, Printer } from "lucide-react";
import QRCode from "qrcode";
import { generateVouchers } from "@/lib/vouchers/actions";
import { formatDurationHuman } from "@/lib/vouchers/expiry";
import { ticketPrefix } from "@/lib/vouchers/batch";
import TicketColorSelect from "./TicketColorSelect";
import {
  DEFAULT_TICKET_COLOR,
  TICKET_COLOR_KEY,
  TICKET_TEMPLATES,
  rememberedWifi,
  type TicketBrand,
} from "@/lib/vouchers/ticket-templates";

type PackageOption = {
  id: string;
  name: string;
  priceCents: number;
  durationValue: number;
  durationUnit: string;
  /** null = forfait commun à tous les routeurs de l'organisation. */
  routerId: string | null;
  active: boolean;
};
/** wifiName : SSID de la zone (auto-setup), sinon nom hotspot, sinon nom du routeur. */
type RouterOption = { id: string; name: string; status: string; wifiName?: string };
type PrintJob = { win: Window; pkg: PackageOption; templateId: string; brand: TicketBrand };

// Dernier réglage mémorisé sur ce navigateur : le gérant regénère souvent le même lot.
const STORAGE_KEY = "slh-quick-generate";

/**
 * Barre de génération EXPRESS au-dessus de la liste des tickets : quantité,
 * forfait, zones et modèle d'impression sur une ligne. « Générer et imprimer »
 * ouvre la fenêtre d'impression dans le geste du clic (sinon le navigateur la
 * bloque), puis y écrit les tickets dès que les codes sont créés.
 */
export default function QuickGenerateBar({
  packages,
  routers,
  brand,
}: {
  packages: PackageOption[];
  routers: RouterOption[];
  brand: TicketBrand;
}) {
  const firstOnline = routers.find((r) => r.status === "online")?.id ?? routers[0]?.id;
  const [quantity, setQuantity] = useState(50);
  const [zones, setZones] = useState<string[]>(firstOnline ? [firstOnline] : []);
  const [packageId, setPackageId] = useState("");
  const [templateId, setTemplateId] = useState(TICKET_TEMPLATES[0].id);
  // null = préfixe automatique du forfait (1j, 3j, 1s…) ; sinon saisi à la main.
  const [prefixEdit, setPrefixEdit] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [color, setColor] = useState(brand.primaryColor || DEFAULT_TICKET_COLOR);
  const [state, action, pending] = useActionState(generateVouchers, undefined);
  const job = useRef<PrintJob | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
        quantity?: number;
        zones?: string[];
        packageId?: string;
        templateId?: string;
      } | null;
      const savedColor = localStorage.getItem(TICKET_COLOR_KEY);
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage n'existe qu'après le montage */
      if (savedColor && /^#[0-9a-f]{6}$/i.test(savedColor)) setColor(savedColor);
      if (!saved) return;
      const known = (saved.zones ?? []).filter((id) => routers.some((r) => r.id === id));
      if (known.length) setZones(known);
      if (saved.quantity && saved.quantity >= 1 && saved.quantity <= 200) setQuantity(saved.quantity);
      if (saved.packageId) setPackageId(saved.packageId);
      if (saved.templateId && TICKET_TEMPLATES.some((t) => t.id === saved.templateId)) setTemplateId(saved.templateId);
    } catch {
      /* réglage illisible : on garde les valeurs par défaut */
    }
  }, [routers]);

  // Forfaits proposés : ceux des zones cochées, puis les forfaits communs.
  const offered = packages.filter((p) => p.active && (p.routerId === null || zones.includes(p.routerId)));
  const chosen = offered.find((p) => p.id === packageId) ?? null;
  const prefix = prefixEdit ?? (chosen ? ticketPrefix(chosen) : "");

  useEffect(() => {
    const current = job.current;
    job.current = null;
    if (!current || !state) return;
    const codes = "codes" in state && Array.isArray(state.codes) ? state.codes : [];
    if (codes.length === 0) {
      current.win.close();
      return;
    }
    const template = TICKET_TEMPLATES.find((t) => t.id === current.templateId) ?? TICKET_TEMPLATES[0];
    const price = `${current.pkg.priceCents.toLocaleString("fr-FR")} XOF`;
    const validity = formatDurationHuman({ ...current.pkg, billingStartsOn: "Upon First Use" });
    Promise.all(
      codes.map(async (code) => ({
        code,
        packageName: current.pkg.name,
        price,
        validity,
        qr: await QRCode.toDataURL(code, { margin: 0, width: 240, errorCorrectionLevel: "M" }),
      })),
    ).then((tickets) => {
      current.win.document.open();
      current.win.document.write(template.buildDocument(tickets, current.brand));
      current.win.document.close();
    });
  }, [state]);

  function remember() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ quantity, zones, packageId, templateId }));
      localStorage.setItem(TICKET_COLOR_KEY, color);
    } catch {
      /* stockage indisponible (navigation privée) : sans conséquence */
    }
  }

  function openPrintWindow() {
    if (!chosen || zones.length === 0 || !(quantity >= 1 && quantity <= 200)) return;
    const win = window.open("", "_blank");
    if (!win) return; // fenêtres bloquées : les tickets restent dans la liste, à imprimer ensuite
    win.document.write("<p style='font-family:sans-serif;padding:2rem'>Création des tickets sur le routeur…</p>");
    // Nom du WiFi de la 1ʳᵉ zone sur les tickets, pas le nom de l'organisation.
    const wifiName = routers.find((r) => r.id === zones[0])?.wifiName;
    const hotspotName = wifiName ? rememberedWifi(wifiName) : brand.hotspotName;
    job.current = { win, pkg: chosen, templateId, brand: { ...brand, hotspotName, primaryColor: color } };
  }

  const error = state && "error" in state ? state.error : null;
  const done = state && "success" in state && state.success ? state.created : 0;
  const lot = state && "batchCode" in state ? state.batchCode : null;
  const zoneLabel =
    zones.length === 0
      ? "aucune zone"
      : zones.length === 1
        ? (routers.find((r) => r.id === zones[0])?.name ?? "1 zone")
        : `${zones.length} zones`;
  const control = "h-10 rounded-lg border border-line bg-paper px-2.5 text-sm text-ink sm:h-9";

  return (
    <form
      action={action}
      onSubmit={remember}
      className="rounded-2xl border border-line bg-paper px-4 py-3 md:px-5"
      aria-label="Génération express de tickets"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-ink">
        <span className="font-medium">Générer</span>
        <input
          name="quantity"
          type="number"
          min={1}
          max={200}
          required
          value={quantity}
          onChange={(e) => setQuantity(Number(e.target.value))}
          aria-label="Quantité"
          className={`${control} w-20 tabular-nums`}
        />
        <span>tickets</span>
        <select
          name="packageId"
          required
          value={chosen ? chosen.id : ""}
          onChange={(e) => {
            setPackageId(e.target.value);
            setPrefixEdit(null);
          }}
          aria-label="Forfait"
          className={`${control} max-w-[14rem]`}
        >
          <option value="" disabled>
            {offered.length ? "Choisir un forfait" : "Aucun forfait sur ces zones"}
          </option>
          {offered.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.priceCents.toLocaleString("fr-FR")} XOF
            </option>
          ))}
        </select>
        <span>sur</span>
        <details className="relative">
          <summary className={`${control} inline-flex cursor-pointer list-none items-center gap-1.5`}>
            {zoneLabel}
            <ChevronDown aria-hidden="true" className="h-4 w-4 text-ink-soft" />
          </summary>
          <div className="absolute left-0 z-20 mt-1 max-h-72 w-64 max-w-[calc(100vw-3rem)] overflow-y-auto rounded-xl border border-line bg-paper p-2 shadow-menu">
            {routers.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-clay/50">
                <input
                  type="checkbox"
                  checked={zones.includes(r.id)}
                  onChange={() => setZones((z) => (z.includes(r.id) ? z.filter((x) => x !== r.id) : [...z, r.id]))}
                />
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${r.status === "online" ? "bg-ok" : "bg-err"}`} />
                <span className="truncate">{r.name}</span>
              </label>
            ))}
          </div>
        </details>
        {zones.map((id) => (
          <input key={id} type="hidden" name="routerIds" value={id} />
        ))}
        <span>modèle</span>
        <select
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
          aria-label="Modèle d'impression"
          className={`${control} max-w-[13rem]`}
        >
          {TICKET_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-ink">
        <label className="inline-flex items-center gap-2">
          Préfixe
          <input
            name="prefix"
            value={prefix}
            onChange={(e) => setPrefixEdit(e.target.value)}
            maxLength={10}
            placeholder="ex : 1j"
            className={`${control} w-24`}
          />
        </label>
        <label className="flex w-full items-center gap-2 sm:inline-flex sm:w-auto">
          <span className="shrink-0">Commentaire du lot</span>
          <input
            name="note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={40}
            placeholder="ex : marché samedi"
            className={`${control} min-w-0 flex-1 sm:w-48 sm:flex-none`}
          />
        </label>
        <span className="flex w-full items-center gap-2 sm:inline-flex sm:w-auto">
          Couleur
          <TicketColorSelect value={color} onChange={setColor} className={`${control} w-full min-w-0 sm:w-60`} />
        </span>
        <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          <button type="submit" disabled={pending} className="btn btn-md btn-outline flex-1 sm:flex-none">
            Générer
          </button>
          <button
            type="submit"
            disabled={pending}
            onClick={openPrintWindow}
            className="btn btn-md btn-primary flex-[2] sm:flex-none"
          >
            {pending ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Printer aria-hidden="true" className="h-4 w-4" />}
            Générer et imprimer
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-sm text-err">
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      {!error && done > 0 && (
        <p role="status" className="mt-2 flex items-center gap-2 text-sm text-ok">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" /> {done} ticket{done > 1 ? "s" : ""} généré{done > 1 ? "s" : ""}
          {lot && (
            <>
              {" "}· lot <span className="font-mono">{lot}</span>
            </>
          )}
          .
        </p>
      )}
    </form>
  );
}
