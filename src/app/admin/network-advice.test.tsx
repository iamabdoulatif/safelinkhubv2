import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdviceList } from "./NetworkNow";
import { adminFr } from "@/lib/i18n/admin/fr";
import type { NetworkNow } from "@/lib/dashboard/reseau";

const t = adminFr.dashboard.advice;
const rendu = (statuts: string[], unsaved = 0) => {
  const fleet = statuts.map((status, i) => ({ id: `r${i}`, name: `Z${i}`, status, clients: 0, seenAt: null }));
  const network: NetworkNow = { fleet, siteCount: 1, traffic: [], activity: [], unsaved };
  return renderToStaticMarkup(createElement(AdviceList, { network, noGateway: false, t }));
};

test("« Tout est en ordre » ne s'affiche jamais avec un routeur hors ligne", () => {
  const html = rendu(["online", "offline", "offline"]);
  assert.match(html, /2 routeurs à remettre en ligne/);
  assert.doesNotMatch(html, /Tout est en ordre/);
  assert.match(rendu(["online"]), /Tout est en ordre/);
});

test("une seule panne mène droit à son diagnostic", () => {
  assert.match(rendu(["online", "offline"]), /href="\/admin\/router\/r1\?tab=diagnostic"/);
});
