import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { adminFr } from "@/lib/i18n/admin/fr";
import { adminEn } from "@/lib/i18n/admin/en";
import { resolveRange } from "@/lib/dashboard/range";
import { buildLedger, ledgerCsv, summarizeLedger, type LedgerCategory } from "@/lib/finance/ledger";
import { vueVentes } from "@/lib/sales/grille";
import { salesCsv } from "@/lib/sales/summary";
import SalesView from "../sales/SalesView";
import TransactionsView from "../transactions/TransactionsView";
import { groupPage } from "./groupPage";

const now = new Date(2026, 8, 12, 12);
const range = resolveRange({ from: "2026-09-01", to: "2026-09-12" }, now);
const picker = { from: range.fromParam, to: range.toParam, activePreset: range.activePreset };
const sales = Array.from({ length: 107 }, (_, i) => ({
  id: String(i), username: `code-${i}`, phone: "001", customerName: null, customerEmail: null, gateway: i % 2 ? "SasPay" : "Genius Pay", paymentReference: null,
  routerId: i === 106 ? null : i % 2 ? "b" : "a", routerName: i === 106 ? null : "Nord",
  packageName: "Jour", status: "paid", createdAt: now, priceCents: i % 2 ? 200 : 300, commissionCents: 10,
}));
const t = adminFr.finance.transactions;
const entries = buildLedger({
  sales,
  floats: [{ id: "f", type: "deposit", amountCents: 500, note: "guichet", createdAt: now }],
  expenses: [{ id: "e", category: "Entretien", amountCents: 1350, note: "réparation", expenseDate: now }],
}, t);
const uri = (csv: string) => "data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + csv);

function render(view: ReactNode) {
  const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {}, bfcacheId: "test" };
  return renderToStaticMarkup(<AppRouterContext.Provider value={router}>{view}</AppRouterContext.Provider>)
    .replaceAll("&amp;", "&").replace(/[\u202f\u00a0]/g, " ");
}

function journal(category: LedgerCategory | null, page: number, group = "day", rows = entries, salesOnly = false) {
  return render(<TransactionsView t={t} locale="fr" salesOnly={salesOnly} grid={adminFr.finance.sales.grid} picker={picker}
    datePickerLabels={adminFr.dashboard.datePicker} entries={rows} summary={summarizeLedger(rows)}
    csvHref={uri(ledgerCsv(rows, c => t.categories[c]))} category={category} page={page} group={group} />);
}

function salesPage(rows = sales) {
  const vue = vueVentes({
    sales: rows, zones: [], range, now, locale: "en", t: adminEn.finance.sales,
    previousCents: 0, conversion: { attempted: 0, paid: 0 }, gateway: "SasPay",
  });
  return render(<SalesView t={adminEn.finance.sales.grid} locale="en" picker={picker}
    datePickerLabels={adminEn.dashboard.datePicker} vue={vue} gateway="saspay"
    gateways={[{ label: "SasPay", slug: "saspay", count: rows.length }]} />);
}

const buttons = (html: string) => [...html.matchAll(/<button [^>]*aria-expanded="true"[^>]*>(.*?)<\/button>/g)]
  .map(([, body]) => body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

test("groupes multi-pages : pas de doublon, pas de perte, ni de mutation du CSV", () => {
  const original = salesCsv(sales);
  const zones = { id: "zone", label: "Zone", key: (s: typeof sales[number]) => s.routerId, name: () => "Nord" };
  const pages = [1, 2, 3].map(page => groupPage(sales, page, 50, s => s.priceCents, zones));
  assert.deepEqual(pages.map(p => p.groups.map(g => [g.key, g.rows.length, g.total])), [
    [["a", 50, 15900]], [["a", 3, 15900], ["b", 47, 10600]], [["b", 6, 10600], [null, 1, 300]],
  ]);
  const rows = pages.flatMap(p => p.groups.flatMap(g => g.rows));
  assert.deepEqual(rows, ["a", "b", null].flatMap(id => sales.filter(s => s.routerId === id)));
  assert.equal(salesCsv(sales), original);
});

test("ventes : la passerelle filtrée conserve son brut et son net au-delà des 50 lignes", () => {
  const rows = sales.filter((s) => s.gateway === "SasPay");
  const html = salesPage(rows);
  assert.equal(html.match(/data-grid-row=/g)?.length, 50);
  assert.match(html, /1–50 of 53/);
  assert.ok(html.includes("10,600 ") && html.includes("10,070 "));
  assert.match(html, /Gross for selection/);
  assert.match(html, /gw=saspay/);
  assert.doesNotMatch(html, /Genius Pay/);
  assert.ok(html.includes(adminEn.finance.sales.grid.showMore));
});

test("membre limité : les paramètres de catégorie sont ignorés, même sur une période vide", () => {
  const rows = entries.filter((e) => e.category === "sale");
  const html = journal("expense", 1, "category", rows, true);
  assert.ok(html.includes(uri(ledgerCsv(rows, c => t.categories[c]))));
  assert.doesNotMatch(html, /type=expense|group=category|Par catégorie|toutes catégories|Dépôt|Retrait|Dépense/);
  assert.match(html, /sites autorisés/);
  assert.match(html, /1–50 sur 107/);
  assert.match(html, /26 800 XOF/);
  assert.ok(journal(null, 1, "day", [], true).includes(t.salesHint));
});

test("filtre de catégorie : sous-total limité aux ventes, net et CSV toutes catégories sur les trois pages", () => {
  const fullCsv = uri(ledgerCsv(entries, c => t.categories[c]));
  for (const page of [1, 2, 3]) {
    const html = journal("sale", page);
    assert.match(buttons(html)[0], /12 septembre 2026 · Vente .*sur 107 .*\+26 800 XOF/);
    assert.ok(html.includes("Sous-total de la période · Vente") && html.includes("25 950 XOF"));
    assert.ok(html.includes(fullCsv));
    assert.doesNotMatch(html, /réparation|guichet<\/span>/);
    assert.equal(html.match(/<time /g)?.length, page === 3 ? 7 : 50);
    if (page < 3) assert.ok(html.includes(`?from=2026-09-01&to=2026-09-12&type=sale&group=day&page=${page + 1}`));
  }
  assert.match(buttons(journal(null, 1))[0], /sur 109 .*\+25 950 XOF/);
  assert.match(buttons(journal("expense", 1))[0], /Dépense .*−1 350 XOF/);
  assert.match(buttons(journal(null, 1, "category"))[1], /Dépense 1 mouvement −1 350 XOF/);
});

test("liste chronologique, liens de filtres, page hors bornes, période vide et catégorie vide", () => {
  const html = journal(null, -1, "invalid");
  assert.deepEqual(buttons(html), []);
  assert.match(html, /1–50 sur 109/);
  assert.ok(html.indexOf("guichet</span>") < html.indexOf("réparation</span>"));
  assert.ok(html.includes('href="?from=2026-09-01&to=2026-09-12&type=expense"'));
  const filtered = journal("withdrawal", 1);
  assert.ok(filtered.includes(t.emptyCategory) && filtered.includes("download="));
  const empty = journal(null, 1, "day", []);
  assert.ok(empty.includes(t.emptyPeriod) && !empty.includes("download="));
  assert.ok(salesPage([]).includes(adminEn.finance.sales.emptyPeriod));
});
