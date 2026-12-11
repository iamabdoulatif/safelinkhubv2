"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Loader2 } from "lucide-react";
import QRCode from "qrcode";
import TicketColorSelect from "./TicketColorSelect";
import {
  DEFAULT_TICKET_COLOR,
  DENSE_PER_PAGE,
  TICKET_COLOR_KEY,
  rememberWifi,
  rememberedWifi,
  TICKET_TEMPLATES,
  type TicketBrand,
  type TicketFormat,
  type TicketTemplate,
  type TicketVoucher,
} from "@/lib/vouchers/ticket-templates";
import { useDismiss } from "@/components/ui/useDismiss";

export type SelectedVoucher = {
  code: string;
  packageName: string;
  price?: string | null;
  validity?: string | null;
  wifiName?: string | null;
};

/** Nom du WiFi le plus fréquent de la sélection (une impression = en général une zone). */
function mainWifi(list: SelectedVoucher[]): string | null {
  const n = new Map<string, number>();
  for (const v of list) if (v.wifiName) n.set(v.wifiName, (n.get(v.wifiName) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const FILTERS: { id: "all" | TicketFormat; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "a4", label: "Feuille A4" },
  { id: "thermal", label: "Imprimante de caisse" },
  { id: "labels", label: "Étiquettes" },
];

// Largeur CSS du document rendu (A4 = 210 mm ≈ 794 px ; reçu 58 mm ≈ 260 px avec marges).
const DOC_WIDTH: Record<TicketFormat, number> = { a4: 794, labels: 794, thermal: 260 };

async function withQr(list: SelectedVoucher[]): Promise<TicketVoucher[]> {
  // Le QR encode le code d'accès pour que le client puisse le scanner à la borne.
  return Promise.all(
    list.map(async (v) => ({
      code: v.code,
      packageName: v.packageName,
      price: v.price,
      validity: v.validity,
      qr: await QRCode.toDataURL(v.code, { margin: 0, width: 240, errorCorrectionLevel: "M" }),
    })),
  );
}

/** Rendu RÉEL du modèle (même HTML que l'impression), réduit. sandbox sans
 *  scripts : la boîte d'impression automatique ne s'ouvre pas dans l'aperçu. */
function TemplatePreview({ doc, format, width, height }: { doc: string; format: TicketFormat; width: number; height: number }) {
  const scale = Math.min(1, width / DOC_WIDTH[format]);
  return (
    <div className="relative overflow-hidden rounded-md border border-line-soft bg-white" style={{ width, height }}>
      <iframe
        title="Aperçu du modèle"
        srcDoc={doc}
        sandbox=""
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
        style={{
          width: DOC_WIDTH[format],
          height: height / scale,
          transform: `scale(${scale})`,
          left: format === "thermal" ? (width - DOC_WIDTH.thermal * scale) / 2 : 0,
        }}
      />
    </div>
  );
}

export default function DownloadVouchersModal({
  selectedVouchers,
  brand,
}: {
  selectedVouchers: SelectedVoucher[];
  brand: TicketBrand;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | TicketFormat>("all");
  const [selectedId, setSelectedId] = useState(TICKET_TEMPLATES[0].id);
  const [busy, setBusy] = useState(false);
  const [wifi, setWifi] = useState("");
  const [detectedWifi, setDetectedWifi] = useState("");
  const [color, setColor] = useState(DEFAULT_TICKET_COLOR);
  // Personnalisation appliquée à tous les modèles : nom du WiFi + couleur.
  const styled = useMemo(() => ({ ...brand, hotspotName: wifi.trim() || brand.hotspotName, primaryColor: color }), [brand, wifi, color]);
  // Tickets de la sélection avec leur QR, pour les aperçus (une feuille au plus).
  const [sample, setSample] = useState<TicketVoucher[]>([]);
  const count = selectedVouchers.length;
  const template = TICKET_TEMPLATES.find((t) => t.id === selectedId) ?? TICKET_TEMPLATES[0];
  const shown = TICKET_TEMPLATES.filter((t) => filter === "all" || t.format === filter);

  const sampleKey = selectedVouchers.slice(0, DENSE_PER_PAGE).map((v) => v.code).join(",");
  useEffect(() => {
    if (!open || !sampleKey) return;
    let alive = true;
    withQr(selectedVouchers.slice(0, DENSE_PER_PAGE)).then((t) => alive && setSample(t));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sampleKey résume la sélection
  }, [open, sampleKey]);

  const thumbDocs = useMemo(() => {
    const few = sample.slice(0, 6);
    return Object.fromEntries(TICKET_TEMPLATES.map((t) => [t.id, few.length ? t.buildDocument(few, styled) : ""]));
  }, [sample, styled]);
  const bigDoc = useMemo(() => (sample.length ? template.buildDocument(sample, styled) : ""), [sample, template, styled]);

  async function handleDownload() {
    if (busy || count === 0) return;
    setBusy(true);
    try {
      const rest = await withQr(selectedVouchers.slice(sample.length));
      try {
        localStorage.setItem(TICKET_COLOR_KEY, color);
        if (detectedWifi) rememberWifi(detectedWifi, wifi.trim());
      } catch {
        /* navigation privée : la couleur ne sera pas retenue, sans conséquence */
      }
      const doc = template.buildDocument([...sample, ...rest], styled);
      const win = window.open("", "_blank");
      if (win) {
        win.document.open();
        win.document.write(doc);
        win.document.close();
      } else {
        // Popups bloqués : on retombe sur un téléchargement du fichier HTML.
        const blob = new Blob([doc], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vouchers-${template.id}.html`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  useDismiss(open, () => setOpen(false));
  return (
    <>
      <button
        onClick={() => {
          const detected = mainWifi(selectedVouchers) ?? "";
          setDetectedWifi(detected);
          setWifi(detected ? rememberedWifi(detected) : "");
          let saved: string | null = null;
          try {
            saved = localStorage.getItem(TICKET_COLOR_KEY);
          } catch {
            /* stockage indisponible */
          }
          setColor(saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved : brand.primaryColor || DEFAULT_TICKET_COLOR);
          setOpen(true);
        }}
        disabled={count === 0}
        type="button"
        className="btn btn-md btn-outline"
      >
        Télécharger la sélection
      </button>

      {open && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[92dvh] w-full max-w-5xl overflow-y-auto rounded-xl bg-paper p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">Imprimer {count} ticket{count > 1 ? "s" : ""}</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Chaque aperçu montre vos vrais tickets. Choisissez un modèle, puis imprimez ou enregistrez en PDF.
                </p>
              </div>
              <button onClick={() => setOpen(false)} aria-label="Fermer">
                <X className="h-5 w-5 text-ink-soft" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-4 rounded-lg border border-line-soft p-3">
              <label className="block text-sm font-medium text-ink">
                Nom du WiFi sur les tickets
                <input
                  value={wifi}
                  onChange={(e) => setWifi(e.target.value)}
                  maxLength={40}
                  placeholder={brand.hotspotName}
                  className="field mt-1 w-64"
                />
              </label>
              <div className="text-sm font-medium text-ink">
                Couleur
                <div className="mt-1">
                  <TicketColorSelect value={color} onChange={setColor} className="field w-full sm:w-60" />
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Format d'impression">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`rounded-full border px-3 py-1 text-sm transition ${
                    filter === f.id ? "border-ink bg-ink text-paper" : "border-line-soft text-ink-soft hover:border-line"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {shown.map((t: TicketTemplate) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    aria-pressed={selectedId === t.id}
                    className={`rounded-lg border p-2 text-left transition ${
                      selectedId === t.id ? "border-ink ring-1 ring-ink" : "border-line-soft hover:border-line"
                    }`}
                  >
                    {thumbDocs[t.id] ? (
                      <TemplatePreview doc={thumbDocs[t.id]} format={t.format} width={150} height={110} />
                    ) : (
                      <div className="flex h-[110px] items-stretch overflow-hidden rounded-md bg-clay p-1">
                        <t.Thumbnail />
                      </div>
                    )}
                    <p className="mt-2 text-sm font-medium text-ink">{t.name}</p>
                    {t.tags[0] && <p className="text-xs text-ink-soft">{t.tags[0]}</p>}
                  </button>
                ))}
              </div>

              <div className="lg:sticky lg:top-0 lg:self-start">
                {bigDoc ? (
                  <TemplatePreview doc={bigDoc} format={template.format} width={340} height={440} />
                ) : (
                  <div className="flex h-[440px] items-center justify-center rounded-md border border-line-soft text-sm text-ink-soft">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Préparation de l&apos;aperçu…
                  </div>
                )}
                <p className="mt-3 text-sm font-medium text-ink">{template.name}</p>
                <p className="mt-1 text-xs text-ink-soft">{template.description}</p>
                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    onClick={() => setOpen(false)}
                    className="rounded-lg border border-line-soft px-4 py-2 text-sm font-medium text-ink-soft hover:bg-clay"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleDownload}
                    disabled={busy}
                    className="btn btn-md btn-secondary inline-flex items-center gap-2"
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {busy ? "Préparation…" : "Imprimer"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
