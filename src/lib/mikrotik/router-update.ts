/**
 * Mise à jour RouterOS + firmware RouterBOARD + paquets, en ligne : la même
 * procédure que l'ancien agent local, exécutée par le serveur à travers le
 * tunnel. Chaque redémarrage est attendu puis VÉRIFIÉ sur le routeur (version,
 * firmware, paquets) avant l'étape suivante ; rien n'est renvoyé deux fois.
 */

export type Row = Record<string, string>;
export interface Pending {
  error(): Error | undefined;
  close(): void;
}
/** Une connexion neuve par appel : le routeur redémarre entre deux étapes. */
export interface Transport {
  read(path: string): Promise<Row[]>;
  command(words: string[]): Promise<void>;
  /** Commande qui redémarre le routeur : la session reste ouverte jusqu'à la coupure. */
  begin(words: string[]): Promise<Pending>;
}
export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export type UpdateProgress = { step: "check" | "routeros" | "apply" | "done"; message: string };

/** Nom de paquet RouterOS (container, zerotier, wifi-qcom…) : jamais d'injection de mots API. */
export const PACKAGE_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
export type PackageInfo = { name: string; installed: boolean; version?: string };

const POLL_MS = 10_000;
const REBOOT_TIMEOUT_MS = 15 * 60_000;
const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const enabled = (v: string | undefined) => v === "yes" || v === "true";
const toPackage = (row: Row): PackageInfo => ({
  name: row.name,
  installed: !enabled(row.available) && !enabled(row.disabled),
  version: row.version || undefined,
});

function versionParts(value: string): number[] {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?(?:\s|$)/.exec(value);
  if (!m) throw new Error(`Version non stable ou non reconnue : ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}
function compareVersions(a: string, b: string) {
  const l = versionParts(a), r = versionParts(b);
  return l[0] - r[0] || l[1] - r[1] || l[2] - r[2];
}
async function readOne(t: Transport, path: string) {
  const row = (await t.read(path))[0];
  if (!row) throw new Error(`Réponse vide : ${path}`);
  return row;
}

/** CHR/x86 : pas de RouterBOARD, le menu lui-même est inconnu (« no such command prefix »). */
const readBoard = (t: Transport) =>
  t.read("/system/routerboard/print").catch((error: Error) => {
    if (/no such command/i.test(error.message)) return [] as Row[];
    throw error;
  });

/**
 * RouterOS refuse faute de droits : chercher une version exige « policy »,
 * redémarrer exige « reboot ». Seul un compte admin du routeur rend « policy »
 * au compte de service.
 */
export const isRightsRefusal = (error: unknown) => error instanceof Error && /not enough permissions/i.test(error.message);

/**
 * Statut provisoire : RouterOS les termine tous par « ... » (« finding out
 * latest version... », puis « getting changelog... » sur les versions récentes).
 * On reconnaît la forme, pas une liste de mots : l'étape du changelog, absente
 * de la liste, arrêtait la mise à jour en route (HS-PK18, 24/12/2026).
 */
const SEARCHING = /\.\.\.\s*$|finding|checking/i;

/** Lance la recherche de mise à jour (canal du routeur inchangé) et attend son verdict. */
async function checkForUpdates(t: Transport, clock: Clock) {
  await t.command(["/system/package/update/check-for-updates", "=once="]);
  let update = await readOne(t, "/system/package/update/print");
  for (let poll = 0; SEARCHING.test(update.status ?? "") && poll < 12; poll++) {
    await clock.sleep(5000);
    update = await readOne(t, "/system/package/update/print");
  }
  return update;
}

/** État lisible par l'interface : versions, firmware, paquets installés et disponibles. */
export async function readUpdateState(t: Transport, clock: Clock = realClock) {
  let note: string | undefined;
  let needsAdmin = false;
  let update: Row = {};
  try {
    update = await checkForUpdates(t, clock);
    if (/error|failed/i.test(update.status ?? "")) note = `Recherche de mise à jour impossible (${update.status}).`;
  } catch (error) {
    needsAdmin = isRightsRefusal(error);
    note = `Recherche de mise à jour impossible : ${error instanceof Error ? error.message : "erreur"}.`;
  }
  const resource = await readOne(t, "/system/resource/print");
  const board = (await readBoard(t))[0] ?? {};
  const packages = (await t.read("/system/package/print"))
    .filter((row) => row.name)
    .map(toPackage)
    // routeros d'abord : paquet système, mis à jour avec RouterOS, jamais décoché.
    .sort((a, b) => Number(b.name === "routeros") - Number(a.name === "routeros") || a.name.localeCompare(b.name));
  return {
    version: resource.version,
    latest: update["latest-version"] || undefined,
    channel: update.channel || undefined,
    firmware: board["current-firmware"] || undefined,
    firmwareTarget: board["upgrade-firmware"] || undefined,
    packages,
    note,
    needsAdmin,
  };
}

class IdentityError extends Error {}
class UpdateError extends Error {}

export async function runRouterUpdate(
  t: Transport,
  report: (p: UpdateProgress) => void,
  options: { routeros: boolean; packages?: string[] },
  clock: Clock = realClock,
) {
  const board = (await readBoard(t))[0] ?? {};
  // CHR/x86 n'ont pas de numéro de série : le tunnel suffit alors à l'identité.
  const serial = board["serial-number"];
  const resource = await readOne(t, "/system/resource/print");
  // Firmware seul (redémarrage compris) : la procédure est la même en v6.
  if (versionParts(resource.version)[0] !== 7 && (options.routeros || options.packages)) {
    throw new Error("La mise à jour en ligne exige RouterOS 7. Depuis RouterOS 6, passez par la procédure de migration.");
  }
  const assertIdentity = async () => {
    if (!serial) return;
    const now = (await readBoard(t))[0];
    if (now?.["serial-number"] !== serial) throw new IdentityError("Identité du routeur différente : arrêt du suivi.");
  };
  async function waitFor(pending: Pending, path: string, done: (row: Row) => boolean | Promise<boolean>) {
    const deadline = clock.now() + REBOOT_TIMEOUT_MS;
    try {
      while (clock.now() < deadline) {
        if (pending.error()) throw pending.error();
        await clock.sleep(POLL_MS);
        try {
          await assertIdentity();
          const row = await readOne(t, path);
          if (pending.error()) throw pending.error();
          if (await done(row)) return;
          const update = await readOne(t, "/system/package/update/print");
          if (/error|failed|not enough/i.test(update.status ?? "")) throw new UpdateError(update.status);
        } catch (error) {
          if (error instanceof IdentityError || error instanceof UpdateError || pending.error()) throw error;
          // Routeur hors ligne pendant le redémarrage : on attend, sans rien renvoyer.
        }
      }
      throw new Error("Délai dépassé (15 min) : changement non confirmé sur le routeur. Aucune étape suivante n'a été lancée.");
    } finally {
      pending.close();
    }
  }

  // Firmware FORCÉ à suivre RouterOS : auto-upgrade=yes flashe la RouterBOOT
  // dès le redémarrage de mise à jour (et pour celles faites depuis WinBox).
  // Posé juste avant le premier redémarrage, jamais avant les vérifications.
  // Absent sur CHR/x86.
  let firmwareForced = false;
  const forceFirmware = async () => {
    if (firmwareForced) return;
    firmwareForced = true;
    const settings = (await t.read("/system/routerboard/settings/print").catch(() => []))[0];
    if (settings && !enabled(settings["auto-upgrade"])) {
      await t.command(["/system/routerboard/settings/set", "=auto-upgrade=yes"]).catch(() => {});
    }
  };

  const changes: string[] = [];
  // Les versions intermédiaires proposées par MikroTik sont suivies, avec une borne.
  for (let round = 0; options.routeros; round++) {
    if (round === 5) throw new Error("Limite de mises à jour intermédiaires atteinte. Relancez après vérification de la version.");
    report({ step: "check", message: "Recherche de la dernière version de RouterOS…" });
    await assertIdentity();
    const update = await checkForUpdates(t, clock);
    if (/error|failed/i.test(update.status ?? "")) throw new Error(update.status);
    // Changelog encore en route après une minute : la version cible, elle, est
    // connue (latest-version, contrôlée plus bas). Le texte n'arrête rien.
    if (!/New version is available|System is already up to date|getting changelog/i.test(update.status ?? "")) {
      throw new Error(`Recherche de mise à jour non terminée : ${update.status ?? "statut absent"}`);
    }
    const current = (await readOne(t, "/system/resource/print")).version;
    const latest = update["latest-version"];
    if (!latest) throw new Error("Aucune version cible fournie : vérifiez Internet et le DNS du routeur.");
    const cmp = compareVersions(latest, current);
    if (cmp < 0) throw new Error("Le canal propose une version plus ancienne : rétrogradation refusée ici.");
    if (cmp === 0) break;
    report({ step: "routeros", message: `Installation de RouterOS ${latest} : téléchargement puis redémarrage automatique.` });
    await assertIdentity();
    await forceFirmware();
    const pending = await t.begin(["/system/package/update/install"]);
    await waitFor(pending, "/system/resource/print", (row) => compareVersions(row.version, latest) === 0);
    changes.push(`RouterOS ${current} → ${latest}`);
  }

  // Firmware : sa cible suit le RouterOS installé, donc APRÈS la mise à jour.
  // Paquets : activés/désinstallés puis apply-changes, dont le redémarrage
  // applique aussi le firmware. Absent sur CHR/x86.
  const fw = (await readBoard(t))[0] ?? {};
  const target = fw["upgrade-firmware"];
  const flashFirmware = !!target && fw["current-firmware"] !== target;
  const wanted = [...new Set(options.packages ?? [])];
  const bad = wanted.find((name) => !PACKAGE_NAME.test(name));
  if (bad) throw new Error(`Nom de paquet invalide : ${bad}`);
  const rows = options.packages ? await t.read("/system/package/print") : [];
  const missing = wanted.filter((name) => !rows.some((row) => row.name === name));
  if (missing.length) throw new Error(`Paquet introuvable pour cette version de RouterOS : ${missing.join(", ")}.`);
  const toEnable = rows.filter((row) => wanted.includes(row.name) && !toPackage(row).installed);
  // Installé mais décoché → désinstallé. routeros (système) n'est jamais retiré.
  const toRemove = rows.filter((row) => row.name !== "routeros" && !wanted.includes(row.name) && toPackage(row).installed);
  const pkgChanges = toEnable.length + toRemove.length;
  if (flashFirmware || pkgChanges) {
    const parts = [
      flashFirmware && `firmware ${fw["current-firmware"] ?? "?"} → ${target}`,
      toEnable.length && `installation de ${toEnable.map((row) => row.name).join(", ")}`,
      toRemove.length && `désinstallation de ${toRemove.map((row) => row.name).join(", ")}`,
    ].filter((part): part is string => !!part);
    report({ step: "apply", message: `${parts.join(", ")} puis redémarrage automatique.` });
    await assertIdentity();
    await forceFirmware();
    // Déjà flashé par auto-upgrade : un refus ici n'arrête rien, le
    // redémarrage ci-dessous applique et la vérification tranche.
    if (flashFirmware) await t.command(["/system/routerboard/upgrade"]).catch(() => {});
    if (toEnable.length) await t.command(["/system/package/enable", `=numbers=${toEnable.map((row) => row[".id"]).join(",")}`]);
    if (toRemove.length) await t.command(["/system/package/uninstall", `=numbers=${toRemove.map((row) => row[".id"]).join(",")}`]);
    const pending = await t.begin([pkgChanges ? "/system/package/apply-changes" : "/system/reboot"]);
    await waitFor(pending, board["current-firmware"] ? "/system/routerboard/print" : "/system/resource/print", async (row) => {
      if (flashFirmware && row["current-firmware"] !== target) return false;
      if (!pkgChanges) return true;
      const now = await t.read("/system/package/print");
      const installed = (name: string) => now.some((r) => r.name === name && toPackage(r).installed);
      return toEnable.every((p) => installed(p.name)) && toRemove.every((p) => !installed(p.name));
    });
    changes.push(...parts);
  }
  const version = (await readOne(t, "/system/resource/print")).version;
  report({ step: "done", message: changes.length ? `Confirmé sur le routeur : ${changes.join(", ")}.` : "Déjà à jour : rien à changer." });
  return { version, changes };
}
