import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import {
  inspectExpiryFormats,
  isCorruptedExpiryComment,
  isIsoExpiryComment,
  isMikhmonExpiryComment,
  isoToMikhmonComment,
  profileDurationsSeconds,
} from "./ticket-expiry-format";
import { resumeReparationDates } from "./resume-reparation-dates";

describe("reconnaissance des deux formats", () => {
  it("distingue l'ISO de RouterOS 7.24 du format MikHmon", () => {
    assert.equal(isIsoExpiryComment("2026-08-24 20:15:40"), true);
    assert.equal(isIsoExpiryComment("aug/24/2026 20:15:40"), false);
    assert.equal(isMikhmonExpiryComment("aug/24/2026 20:15:40"), true);
    assert.equal(isMikhmonExpiryComment("2026-08-24 20:15:40"), false);
  });

  it("ne prend pas un bon non utilisé pour une date", () => {
    /* « vc-891-08.22.24- » est le préfixe d'un lot MikHmon : le ticket n'a pas
       encore servi, il n'a donc PAS d'expiration. Le confondre avec une date
       cassée ferait réécrire des milliers de lignes pour rien. */
    for (const c of ["vc-891-08.22.24-", "", "up-12-", "counters and limits for trial users"]) {
      assert.equal(isIsoExpiryComment(c), false, c);
      assert.equal(isMikhmonExpiryComment(c), false, c);
    }
  });
});

describe("conversion ISO → MikHmon", () => {
  it("garde l'INSTANT, change seulement l'écriture", () => {
    assert.equal(isoToMikhmonComment("2026-08-24 20:15:40"), "aug/24/2026 20:15:40");
    assert.equal(isoToMikhmonComment("2026-03-15 09:24:32"), "mar/15/2026 09:24:32");
    assert.equal(isoToMikhmonComment("2026-01-01 00:00:00"), "jan/01/2026 00:00:00");
    assert.equal(isoToMikhmonComment("2026-12-31 23:59:59"), "dec/31/2026 23:59:59");
  });

  it("préserve le champ libre du commentaire", () => {
    /* MikHmon lit l'expiration en 0→20 et un commentaire libre à partir de 21 ;
       le SaaS y écrit la date de première connexion. La perdre effacerait ce
       que l'opérateur lit dans sa liste de tickets. */
    assert.equal(
      isoToMikhmonComment("2026-08-24 20:15:40 debut aug/23/2026 20:15:40"),
      "aug/24/2026 20:15:40 debut aug/23/2026 20:15:40",
    );
  });

  it("refuse ce qu'il n'a pas compris", () => {
    assert.equal(isoToMikhmonComment("aug/24/2026 20:15:40"), null);
    assert.equal(isoToMikhmonComment("2026-13-01 00:00:00"), null, "mois 13");
    assert.equal(isoToMikhmonComment("2026-00-10 00:00:00"), null, "mois 0");
    assert.equal(isoToMikhmonComment("2026-08-32 00:00:00"), null, "jour 32");
    assert.equal(isoToMikhmonComment(""), null);
  });
});

describe("inspection d'un parc de tickets", () => {
  it("compte chaque famille et ne propose QUE l'ISO à la réécriture", () => {
    const users = [
      { ".id": "*1", name: "ei46", comment: "2026-08-25 02:15:40" },
      { ".id": "*2", name: "93867", comment: "2026-03-15 09:24:32" },
      { ".id": "*3", name: "58495", comment: "aug/22/2026 14:26:32" },
      { ".id": "*4", name: "uv23", comment: "vc-891-08.22.24-" },
      { ".id": "*5", name: "sans", comment: undefined },
    ];
    const r = inspectExpiryFormats(users);
    assert.equal(r.isoCount, 2);
    assert.equal(r.mikhmonCount, 1);
    assert.equal(r.otherCount, 2);
    assert.deepEqual(
      r.aReecrire.map((l) => [l.name, l.to]),
      [
        ["ei46", "aug/25/2026 02:15:40"],
        ["93867", "mar/15/2026 09:24:32"],
      ],
    );
  });

  it("ignore une ligne sans identifiant — on ne peut pas l'écrire", () => {
    const r = inspectExpiryFormats([{ name: "x", comment: "2026-08-25 02:15:40" }]);
    assert.equal(r.isoCount, 1, "elle est bien COMPTÉE dans le constat");
    assert.equal(r.aReecrire.length, 0, "mais pas proposée à l'écriture");
  });
});

describe("le correctif est branché sur le diagnostic", () => {
  it("l'audit lève un constat corrigeable", async () => {
    const src = await readFile(new URL("./router-audit.ts", import.meta.url), "utf8");
    assert.match(src, /inspectExpiryFormats\(/);
    assert.match(src, /"ticket-expiry-iso"/);
    assert.match(src, /"ticket-expiry",?\s*\n?\s*\);/);
  });

  it("le correctif RÉÉCRIT et ne supprime rien", async () => {
    /* Supprimer des comptes depuis le SaaS contournerait les règles du profil.
       On rend la date lisible ; c'est le balayage du routeur qui tranche. */
    const src = await readFile(new URL("./router-audit-fixes.ts", import.meta.url), "utf8");
    const bloc = src.slice(src.indexOf("export async function rewriteIsoExpiryComments"));
    assert.match(bloc, /\/ip\/hotspot\/user\/set/);
    assert.doesNotMatch(bloc, /\/ip\/hotspot\/user\/remove/);
    assert.doesNotMatch(bloc, /\/ip\/hotspot\/active\/remove/);
  });

  it("l'écran propose le bouton", async () => {
    const src = await readFile(
      new URL("../../components/mikrotik/apply-router-fix.ts", import.meta.url),
      "utf8",
    );
    assert.match(src, /"ticket-expiry": \(id\) => fixRouterTicketExpiryFormat\(id\)/);
  });
});

describe("réparation des dates, routeur par routeur", () => {
  const lire = (f: string) => readFile(new URL(f, import.meta.url), "utf8");

  it("ne touche qu'un routeur du compte, et referme la connexion", async () => {
    const src = await lire("./actions.ts");
    const debut = src.indexOf("export async function repairRouterTicketDates");
    const bloc = src.slice(debut, src.indexOf("\nexport async function", debut + 10));
    assert.match(bloc, /requireCapability\("routers"\)/);
    assert.match(bloc, /denyRouterForSession\(router, session\)/);
    assert.match(bloc, /client\.close\(\)/);
    assert.doesNotMatch(src, /fixAllRoutersTicketExpiryFormat/, "plus de passage sur tout le parc");
  });

  it("se lance depuis le menu du routeur et l'onglet Maintenance, plus depuis le parc", async () => {
    const dossier = "../../app/admin/router/";
    assert.match(await lire(`${dossier}RouterRowActions.tsx`), /repairRouterTicketDates\(routerId\)/);
    assert.match(await lire(`${dossier}[id]/MaintenancePanel.tsx`), /repairRouterTicketDates\(routerId\)/);
    assert.doesNotMatch(await lire(`${dossier}FleetActions.tsx`), /TicketExpiry/);
  });

  it("dit ce qui a été réparé, ou qu'il n'y avait rien à faire", () => {
    const rien = { dates: 0, echecs: 0, reconstruites: 0, balayages: 0, connexions: 0, ventes: 0 };
    assert.equal(resumeReparationDates(rien), "Toutes les dates sont déjà au bon format.");
    assert.equal(
      resumeReparationDates({ ...rien, dates: 12, reconstruites: 1, ventes: 1 }),
      "12 dates réparées, dont 1 recalculée d'après la durée du forfait. 1 vente de nouveau visible dans les rapports. Les tickets périmés partiront d'ici 3 minutes.",
    );
    // Un échec ne se cache pas derrière un « tout va bien ».
    assert.match(resumeReparationDates({ ...rien, echecs: 2 }), /2 dates non réparées/);
  });
});

describe("date corrompue par une double conversion", () => {
  const CORROMPU = "jan/02/sep/  21:40:3";

  it("reconnaît l'année qui est un nom de mois", () => {
    assert.equal(isCorruptedExpiryComment(CORROMPU), true);
    // Une vraie date MikHmon ne doit jamais être prise pour corrompue.
    assert.equal(isCorruptedExpiryComment("sep/06/2026 21:40:30"), false);
    assert.equal(isCorruptedExpiryComment("2026-09-06 21:40:30"), false);
    assert.equal(isCorruptedExpiryComment("vc-427-06.26.26-ali"), false);
  });

  it("le balayage la prend pour une vraie date — d'où le ticket éternel", () => {
    // Positions 3 et 6 sont des « / » : c'est le test exact du script routeur.
    assert.equal(isMikhmonExpiryComment(CORROMPU), true);
  });

  it("reconstruit l'échéance sur la durée du forfait, comptée depuis maintenant", () => {
    const maintenant = new Date("2026-09-04T22:00:00.000Z");
    const vue = inspectExpiryFormats(
      [{ ".id": "*1", name: "t1", profile: "02-JOURS", comment: CORROMPU }],
      { "02-JOURS": 2 * 86400 },
      maintenant,
    );
    assert.equal(vue.corruptedCount, 1);
    assert.deepEqual(vue.aReecrire, [
      { id: "*1", name: "t1", from: CORROMPU, to: "sep/06/2026 22:00:00" },
    ]);
  });

  it("sans durée connue, elle est COMPTÉE mais pas réécrite", () => {
    // Inventer une échéance vaut moins qu'un constat : le profil peut avoir
    // été renommé ou supprimé.
    const vue = inspectExpiryFormats([{ ".id": "*1", name: "t1", profile: "?", comment: CORROMPU }]);
    assert.equal(vue.corruptedCount, 1);
    assert.deepEqual(vue.aReecrire, []);
  });

  it("lit la durée d'un profil dans son on-login, pas dans son nom", () => {
    assert.deepEqual(
      profileDurationsSeconds([
        { name: "02-JOURS", "on-login": '/sys sch add name="$user" interval="2d" comment=x' },
        { name: "05-HEURES", "on-login": 'interval="5h"' },
        { name: "SANS-SCRIPT", "on-login": "" },
      ]),
      { "02-JOURS": 172800, "05-HEURES": 18000 },
    );
  });
});
