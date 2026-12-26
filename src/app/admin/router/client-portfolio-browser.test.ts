import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterAndSortClients,
  groupByColumn,
  normalizeSearch,
  portfolioInitials,
  summarizePortfolios,
  type PortfolioSort,
} from "./client-portfolio-browser";
import type { ClientPortfolio } from "./router-portfolio";

const mk = (name: string, total: number, online: number, offline: number): ClientPortfolio => ({
  id: name,
  name,
  memberCount: 1,
  routerCounts: { total, online, configuring: total - online - offline, offline },
});

const clients = [
  mk("Nébié-Services", 3, 1, 2),
  mk("Kirowoza", 0, 0, 0),
  mk("AKR-IT-NETWORK", 5, 5, 0),
];

describe("recherche insensible aux accents", () => {
  it("« nebie » retrouve « Nébié-Services »", () => {
    assert.equal(normalizeSearch("Nébié"), "nebie");
    const r = filterAndSortClients(clients, "nebie", "name");
    assert.deepEqual(r.map((c) => c.name), ["Nébié-Services"]);
  });
  it("requête vide = tous", () => {
    assert.equal(filterAndSortClients(clients, "", "name").length, 3);
    assert.equal(filterAndSortClients(clients, "   ", "name").length, 3);
  });
  it("aucune correspondance = liste vide", () => {
    assert.equal(filterAndSortClients(clients, "zzz", "name").length, 0);
  });
});

describe("tri", () => {
  it("par nom (accents ignorés)", () => {
    assert.deepEqual(
      filterAndSortClients(clients, "", "name").map((c) => c.name),
      ["AKR-IT-NETWORK", "Kirowoza", "Nébié-Services"],
    );
  });
  it("par nombre de routeurs décroissant", () => {
    assert.deepEqual(
      filterAndSortClients(clients, "", "routers").map((c) => c.routerCounts.total),
      [5, 3, 0],
    );
  });
  it("hors ligne d'abord met en tête ceux qui demandent une action", () => {
    assert.equal(filterAndSortClients(clients, "", "offline")[0].name, "Nébié-Services");
  });
  it("ne mute pas le tableau d'entrée", () => {
    const before = clients.map((c) => c.name);
    filterAndSortClients(clients, "", "routers" as PortfolioSort);
    assert.deepEqual(clients.map((c) => c.name), before);
  });
});

describe("résumé agrégé", () => {
  it("somme organisations / routeurs / en ligne / hors ligne", () => {
    assert.deepEqual(summarizePortfolios(clients), {
      organizations: 3,
      routers: 8,
      online: 6,
      offline: 2,
    });
  });
});

describe("filtre rapide « avec routeurs hors ligne »", () => {
  it("ne garde que les organisations à routeur hors ligne", () => {
    const r = filterAndSortClients(clients, "", "name", { onlyOffline: true });
    assert.deepEqual(r.map((c) => c.name), ["Nébié-Services"]);
  });
  it("se combine avec la recherche", () => {
    // « akr » n'a pas de hors-ligne → filtre offline vide le résultat.
    assert.equal(filterAndSortClients(clients, "akr", "name", { onlyOffline: true }).length, 0);
  });
  it("désactivé = comportement inchangé", () => {
    assert.equal(filterAndSortClients(clients, "", "name", { onlyOffline: false }).length, 3);
  });
});

describe("tableau par état", () => {
  it("range chaque organisation dans une seule colonne", () => {
    const groups = groupByColumn([
      mk("Tout coupé", 2, 0, 2),
      mk("Moitié", 2, 1, 1),
      mk("Coupé et config", 2, 0, 1),
      mk("Config", 2, 1, 0),
      mk("Sain", 2, 2, 0),
      mk("Vide", 0, 0, 0),
    ]);
    assert.deepEqual(
      Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.map((c) => c.name)])),
      {
        offline: ["Tout coupé"],
        partial: ["Moitié", "Coupé et config"],
        configuring: ["Config"],
        online: ["Sain"],
        empty: ["Vide"],
      },
    );
  });
  it("tire les initiales du nom utile", () => {
    assert.equal(portfolioInitials("Organisation de Abdoul karim"), "AK");
    assert.equal(portfolioInitials("NEBIE-SERVICES"), "NS");
    assert.equal(portfolioInitials("Kirowoza"), "KI");
  });
});
