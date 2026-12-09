import test from "node:test";
import assert from "node:assert/strict";
import { BUSINESS_PER_PAGE, DENSE_PER_PAGE, TICKET_TEMPLATES } from "./ticket-templates";

const brand = { hotspotName: "YAHYA WIFI" };
const tickets = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ code: `C${i}`, packageName: "01-SEMAINE", price: "700 F", qr: "data:image/png;base64,x" }));

test("planche A4 : au moins 60 tickets par feuille, une feuille par bloc", () => {
  assert.ok(DENSE_PER_PAGE >= 60);
  const dense = TICKET_TEMPLATES.find((t) => t.id === "dense");
  assert.ok(dense && dense.format === "a4");
  const doc = dense.buildDocument(tickets(DENSE_PER_PAGE * 2 + 1), brand);
  assert.equal(doc.match(/<section class="sheet">/g)?.length, 3);
  assert.equal(doc.match(/class="d-cell"/g)?.length, DENSE_PER_PAGE * 2 + 1);
});

test("chaque modèle a un format pour les filtres de la galerie", () => {
  for (const t of TICKET_TEMPLATES) assert.ok(["a4", "thermal", "labels"].includes(t.format), t.id);
  assert.equal(TICKET_TEMPLATES[0].id, "dense");
});

test("voucher business : 60 par feuille A4, avec QR", () => {
  assert.equal(BUSINESS_PER_PAGE, 60);
  const business = TICKET_TEMPLATES.find((t) => t.id === "business");
  assert.ok(business && business.format === "a4");
  const doc = business.buildDocument(tickets(121), brand);
  assert.equal(doc.match(/<section class="sheet">/g)?.length, 3);
  assert.equal(doc.match(/class="b-cell"/g)?.length, 121);
  assert.equal(doc.match(/<img src="data:image\/png/g)?.length, 121);
});
