import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFleet, copyDate, hardwareLabel, type Backup, type RouterOption } from "./backup-fleet";

const now = new Date("2026-12-24T12:00:00Z");
const copie = (id: string, routerId: string | null, createdAt: string, routerName = "R"): Backup => ({
  id, routerId, routerName, model: null, rosVersion: null, trigger: "auto", sizeBytes: 1, counts: {}, createdAt, orphan: routerId === null,
});
const routeur = (id: string, name: string, status = "online"): RouterOption => ({ id, name, status, model: null });

describe("couverture des sauvegardes", () => {
  it("un routeur sans aucune copie figure dans la liste, en tête", () => {
    const rows = buildFleet(
      [copie("a", "r1", "2026-12-24T02:54:00Z")],
      [routeur("r1", "BOUAKE"), routeur("r2", "TEST", "offline")],
      now,
    );
    assert.deepEqual(rows.map((r) => [r.name, r.state]), [["TEST", "none"], ["BOUAKE", "fresh"]]);
  });

  it("une nuit manquée suffit à passer « en retard »", () => {
    const etat = (date: string) => buildFleet([copie("a", "r1", date)], [routeur("r1", "R")], now)[0].state;
    assert.equal(etat("2026-12-23T02:54:00Z"), "fresh", "33 h : la nuit dernière a pu glisser");
    assert.equal(etat("2026-12-22T02:54:00Z"), "late");
  });

  it("la copie la plus récente vient en premier, quel que soit l'ordre reçu", () => {
    const [row] = buildFleet(
      [copie("vieille", "r1", "2026-12-20T02:50:00Z"), copie("neuve", "r1", "2026-12-24T02:50:00Z")],
      [routeur("r1", "R")],
      now,
    );
    assert.deepEqual(row.copies.map((c) => c.id), ["neuve", "vieille"]);
  });

  it("deux routeurs supprimés gardent chacun leur ligne", () => {
    const rows = buildFleet(
      [copie("a", null, "2026-12-01T02:50:00Z", "ANCIEN-A"), copie("b", null, "2026-12-02T02:50:00Z", "ANCIEN-B")],
      [],
      now,
    );
    assert.deepEqual(rows.map((r) => [r.name, r.state, r.copies.length]), [["ANCIEN-A", "retired", 1], ["ANCIEN-B", "retired", 1]]);
  });

  it("un routeur à installer ou remplacé n'est pas réclamé", () => {
    assert.deepEqual(buildFleet([], [routeur("r1", "NEUF", "pending"), routeur("r2", "VIEUX", "replaced")], now), []);
    const [row] = buildFleet([copie("a", "r2", "2026-12-24T02:50:00Z")], [routeur("r2", "VIEUX", "replaced")], now);
    assert.equal(row.state, "retired", "ses copies restent restaurables");
  });

  it("dit le jour en clair, à l'heure de la capture", () => {
    assert.equal(copyDate("2026-12-24T02:54:00Z", now), "aujourd’hui à 02:54");
    assert.equal(copyDate("2026-12-23T02:50:00Z", now), "hier à 02:50");
    assert.equal(copyDate("2026-12-21T02:51:00Z", now), "21 déc. à 02:51");
  });

  it("écrit le modèle et la version comme sur la boîte", () => {
    assert.equal(hardwareLabel("hAP ax^2", "7.23.1 (stable)"), "hAP ax² · RouterOS 7.23.1");
    assert.equal(hardwareLabel(null, null), "Modèle inconnu");
  });
});
