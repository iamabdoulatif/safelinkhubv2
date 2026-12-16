import type { RouterOSClient } from "./client";

/**
 * Correctifs d'audit à ÉCRITURE (par opposition aux constats lecture-seule de
 * router-audit.ts) : complétion des policies du groupe API et mise à niveau du
 * firmware RouterBOARD. Isolés ici pour que la DÉTECTION (router-audit.ts) et
 * les CORRECTIFS (server actions) partagent exactement les mêmes constantes.
 */

// ── Groupe API : policies requises par MikHmon ──────────────────────────────

/** Nom du groupe du compte de service API créé par install-vpn.rsc. */
export const API_GROUP_NAME = "safelinkhub-group";

/**
 * Policies dont le compte de service a besoin. `policy` est la permission
 * historiquement manquante (routeurs provisionnés avant correctif) : sans elle,
 * le MikHmon hébergé — qui se connecte AVEC ce compte — ne peut pas écrire les
 * scripts `on-login`/`on-logout` des profils, les schedulers d'expiration des
 * tickets, ni les scripts de journal de revenu (`/system script`, comment=
 * mikhmon) qu'il relit pour calculer les recettes. D'où « tickets qui
 * n'expirent pas » + « revenu absent ». `ftp` reste requis pour l'upload du
 * portail captif.
 *
 * `reboot` : sans elle, `/system reboot` renvoie « not enough permissions (9) »
 * et le firmware RouterBOARD stagé par upgradeRouterFirmware ne s'applique
 * JAMAIS (il n'est posé qu'au redémarrage), y compris un reboot planifié — le
 * scheduler tourne sous ce même compte. Mesuré sur DJI-HSPT le 2026-11-16. Le
 * compte peut se l'accorder dès qu'il a déjà « policy » (cas courant depuis le
 * correctif api-policy). On garde le principe de moindre privilège : rien de
 * plus.
 */
export const REQUIRED_API_GROUP_POLICIES = [
  "api",
  "read",
  "write",
  "policy",
  "test",
  "sensitive",
  "ssh",
  "ftp",
  "reboot",
] as const;

/**
 * Policies MANQUANTES dans un champ `policy=` RouterOS (ex.
 * "ssh,ftp,read,write,test,sensitive,api,!policy,…"). Ne compte que les
 * permissions ACTIVES (on ignore celles préfixées de `!`).
 */
export function missingApiGroupPolicies(policyField: string | undefined | null): string[] {
  const present = new Set(
    (policyField ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && !p.startsWith("!")),
  );
  return REQUIRED_API_GROUP_POLICIES.filter((p) => !present.has(p));
}

export type ApiGroupPolicyResult = {
  /** Le groupe safelinkhub-group existe-t-il ? */
  found: boolean;
  /** Permissions qui manquaient avant correction (vide si déjà conforme). */
  missing: string[];
  /** Un `set` a-t-il été appliqué ? (false = déjà conforme, introuvable ou refusé) */
  applied: boolean;
  /**
   * RouterOS a REFUSÉ l'écriture, faute de droits.
   *
   * C'est le cas normal, pas l'exception : nous nous connectons avec le compte
   * de service, et « policy » est précisément la permission qui autorise à
   * modifier les permissions. Un compte qui ne l'a pas ne peut pas se
   * l'accorder — mesuré sur HSPT-FOUANGA le 2026-09-04 : « not enough
   * permissions (9) ». Ce correctif ne peut donc aboutir que là où
   * l'application se connecte avec un compte complet ; ailleurs, il faut
   * passer par le compte admin du routeur. Le dire vaut mieux que rendre une
   * erreur RouterOS brute que personne ne sait interpréter.
   */
  refused: boolean;
};

/** La commande à taper sur le routeur quand l'API n'a pas le droit de le faire. */
export function apiGroupPolicyCommand(): string {
  return `/user group set ${API_GROUP_NAME} policy=${REQUIRED_API_GROUP_POLICIES.join(",")}`;
}

/**
 * Complète les policies du groupe API si `policy` (ou toute autre requise)
 * manque. Idempotent : no-op si déjà conforme. LECTURE d'abord pour ne réécrire
 * que si nécessaire et pour renvoyer un résumé exact.
 */
export async function ensureApiGroupPolicy(
  client: RouterOSClient,
  timeoutMs = 15000,
): Promise<ApiGroupPolicyResult> {
  const groups = await client
    .talk(["/user/group/print", `?name=${API_GROUP_NAME}`], timeoutMs)
    .catch(() => []);
  const group = groups[0];
  if (!group) return { found: false, missing: [], applied: false, refused: false };

  const missing = missingApiGroupPolicies(group.policy);
  if (missing.length === 0) return { found: true, missing: [], applied: false, refused: false };

  try {
    await client.talk(
      [
        "/user/group/set",
        `=numbers=${group[".id"]}`,
        `=policy=${REQUIRED_API_GROUP_POLICIES.join(",")}`,
      ],
      timeoutMs,
    );
  } catch (err) {
    // « not enough permissions » : le compte de service ne peut pas s'accorder
    // lui-même la permission qui gouverne les permissions. Rien n'a été écrit.
    if (err instanceof Error && /not enough permissions/i.test(err.message)) {
      return { found: true, missing, applied: false, refused: true };
    }
    throw err;
  }
  return { found: true, missing, applied: true, refused: false };
}

// ── Firmware RouterBOARD ────────────────────────────────────────────────────

export type RouterboardFirmware = {
  routerboard: boolean;
  current: string;
  /** Version que le RouterOS installé embarque pour le RouterBOARD. */
  target: string;
  /** current ≠ target ET c'est bien un RouterBOARD → mise à niveau en attente. */
  pending: boolean;
};

/** Lecture seule de l'état du firmware RouterBOARD. */
export async function readRouterboardFirmware(
  client: RouterOSClient,
  timeoutMs = 15000,
): Promise<RouterboardFirmware> {
  const [rb] = await client.talk(["/system/routerboard/print"], timeoutMs).catch(() => []);
  const routerboard = rb?.routerboard === "true";
  const current = rb?.["current-firmware"] ?? "?";
  const target = rb?.["upgrade-firmware"] ?? "?";
  const pending = routerboard && current !== "?" && target !== "?" && current !== target;
  return { routerboard, current, target, pending };
}

export type RouterboardUpgradeResult = RouterboardFirmware & { applied: boolean };

/**
 * Stage le firmware RouterBOARD embarqué par le RouterOS courant. La commande
 * ÉCRIT le nouveau firmware mais ne redémarre PAS : il s'applique au prochain
 * reboot (à planifier hors-pointe). Idempotent : no-op si déjà à jour ou si ce
 * n'est pas un RouterBOARD (ex. CHR).
 */
export async function upgradeRouterboardFirmware(
  client: RouterOSClient,
  timeoutMs = 15000,
): Promise<RouterboardUpgradeResult> {
  const state = await readRouterboardFirmware(client, timeoutMs);
  if (!state.pending) return { ...state, applied: false };
  await client.talk(["/system/routerboard/upgrade"], timeoutMs);
  return { ...state, applied: true };
}

/** Nom de la tâche planifiée one-shot qui applique le firmware stagé. */
export const FW_REBOOT_SCHEDULER = "slh-fw-reboot";

export type ScheduledRebootResult = {
  /** La tâche a-t-elle été posée ? */
  scheduled: boolean;
  /** Heure locale du routeur (HH:MM:SS) à laquelle elle redémarrera. */
  at: string;
  /** RouterOS a refusé la création (compte sans droit suffisant). */
  refused: boolean;
};

/**
 * Pose une tâche planifiée one-shot qui redémarre le routeur à la PROCHAINE
 * occurrence de `hhmm` (par défaut 03:30, heure locale du routeur) pour
 * appliquer un firmware RouterBOARD stagé, puis se supprime elle-même.
 *
 * Pas de calcul de date : `start-time` seul vise la prochaine occurrence, et
 * `interval=1d` + auto-suppression dans le `on-event` donnent le one-shot sans
 * dépendre du format de date (ISO en 7.24, `mmm/jj/aaaa` avant — voir
 * routeros-724-iso-dates).
 *
 * PIÈGE DE POLITIQUE : le `on-event` HÉRITE de la politique du compte qui pose
 * la ligne (comme repairExpirySweeps). Ce compte doit donc avoir `reboot` À CET
 * INSTANT — or RouterOS fige la politique d'une session à l'ouverture. Après un
 * octroi via ensureApiGroupPolicy, il faut ROUVRIR une session pour que `reboot`
 * soit effectif, sinon le reboot planifié échouera en « not enough
 * permissions ». L'appelant s'en charge. Idempotent : remplace une ligne
 * homonyme.
 */
export async function scheduleRouterboardReboot(
  client: RouterOSClient,
  hhmm = "03:30:00",
  timeoutMs = 15000,
): Promise<ScheduledRebootResult> {
  // Remplacement : deux tâches homonymes ne cohabitent pas. On cherche l'.id
  // (l'API `remove` ne prend pas un nom) ; absente = rien à retirer.
  const existing = (await client
    .talk(["/system/scheduler/print", `?name=${FW_REBOOT_SCHEDULER}`], timeoutMs)
    .catch(() => [])) as Record<string, string>[];
  for (const s of existing) {
    if (s[".id"]) await client.talk(["/system/scheduler/remove", `=.id=${s[".id"]}`], timeoutMs).catch(() => {});
  }

  const onEvent = `/system scheduler remove [find name=${FW_REBOOT_SCHEDULER}]; /system reboot`;
  try {
    await client.talk(
      [
        "/system/scheduler/add",
        `=name=${FW_REBOOT_SCHEDULER}`,
        `=start-time=${hhmm}`,
        `=interval=1d`,
        `=on-event=${onEvent}`,
        `=comment=SafeLinkHub: applique le firmware RouterBOARD stagé au prochain creux, puis se supprime`,
      ],
      timeoutMs,
    );
  } catch (err) {
    if (err instanceof Error && /not enough permissions/i.test(err.message)) {
      return { scheduled: false, at: hhmm, refused: true };
    }
    throw err;
  }
  return { scheduled: true, at: hhmm, refused: false };
}

// ── Tickets épinglés à une adresse MAC ──────────────────────────────────────

export type MacBoundTicketsResult = {
  /** Tickets portant une `mac-address` avant correction. */
  found: number;
  /** Tickets réellement déliés. */
  unbound: number;
  /** Comptes de roaming (nom = MAC) volontairement ÉPARGNÉS. */
  skippedRoaming: number;
  /** Échantillon d'adresses corrigées, pour le message d'interface. */
  sample: string[];
};

/**
 * Un MAC est-il « localement administré », c'est-à-dire une adresse PRIVÉE
 * ALÉATOIRE générée par le téléphone plutôt que gravée par le fabricant ?
 *
 * C'est le deuxième bit de poids faible du premier octet. Ce sont ces adresses
 * qui tournent, et donc celles qui cassent un ticket épinglé.
 */
export function isRandomizedMac(mac: string): boolean {
  const first = Number.parseInt(mac.trim().slice(0, 2), 16);
  return Number.isFinite(first) && (first & 0b10) !== 0;
}

/**
 * Délie les tickets hotspot épinglés à une adresse MAC.
 *
 * POURQUOI : la livraison du portail créait le compte avec `=mac-address=` (le
 * MAC vu à l'achat), pour empêcher le partage du code. Mais les téléphones
 * changent de MAC privée régulièrement — le client revient quelques heures plus
 * tard avec une autre adresse et RouterOS refuse son code. L'anti-partage est
 * assuré autrement, par `shared-users=1` du profil.
 *
 * ÉPARGNE LES COMPTES DE ROAMING : la propagation MAC (lib/roaming) crée
 * volontairement des comptes dont le NOM EST le MAC, pour l'auto-connexion
 * inter-zones. Les délier casserait cette fonctionnalité. On ne touche donc
 * qu'aux comptes dont le nom diffère de l'adresse.
 *
 * Idempotent : relancer sur un routeur déjà corrigé ne trouve rien.
 */
export async function unbindMacBoundTickets(
  client: RouterOSClient,
  timeoutMs = 20000,
): Promise<MacBoundTicketsResult> {
  const heavyMs = Math.max(timeoutMs, 60000);
  const normalize = (value: string | undefined) => (value ?? "").trim().toUpperCase();

  const users = await client
    .talk(["/ip/hotspot/user/print", "=.proplist=.id,name,mac-address"], heavyMs)
    .catch(() => [] as Record<string, string>[]);
  const bound = users.filter((user) => {
    const mac = normalize(user["mac-address"]);
    return mac !== "" && mac !== "00:00:00:00:00:00";
  });
  const roaming = bound.filter((u) => normalize(u.name) === normalize(u["mac-address"]));
  const target = bound.filter((u) => normalize(u.name) !== normalize(u["mac-address"]));
  const sample = target.slice(0, 5).map((u) => `${u.name} (${normalize(u["mac-address"])})`);

  // COMMENT ON DÉLIE. RouterOS 7.x REFUSE `set mac-address=` (vide, « mac address
  // required ») et n'offre ni commande `unset` ni `!mac-address` par l'API ou le
  // moteur de script (tous rejetés — vérifié sur routeur). En revanche
  // `mac-address=00:00:00:00:00:00` est ACCEPTÉ et VIDE le champ : RouterOS traite
  // le MAC nul comme « aucune liaison », et le champ se relit vide ensuite. C'est
  // donc ça, délier un ticket. On épargne les comptes de roaming (name = MAC) et
  // on ne SUPPRIME jamais le ticket (le client garde son code et son expiration).
  let unbound = 0;
  for (const u of target) {
    const id = u[".id"];
    if (!id) continue;
    try {
      await client.talk(
        ["/ip/hotspot/user/set", `=.id=${id}`, "=mac-address=00:00:00:00:00:00"],
        timeoutMs,
      );
      unbound += 1;
    } catch {
      // Un échec isolé ne doit pas arrêter le balayage du routeur.
    }
  }
  return { found: target.length, unbound, skippedRoaming: roaming.length, sample };
}

// ── Format des dates d'expiration ────────────────────────────────────────
import { inspectExpiryFormats, profileDurationsSeconds } from "./ticket-expiry-format";

export type ExpiryFormatFixResult = {
  /** Tickets trouvés au format ISO. */
  found: number;
  /** Tickets à la date corrompue (année = nom de mois) — voir isCorruptedExpiryComment. */
  corrupted: number;
  /** Tickets effectivement réécrits. */
  rewritten: number;
  /** Échecs d'écriture (routeur qui refuse, ligne disparue entre-temps). */
  failed: number;
};

/**
 * Réécrit au format MikHmon les expirations rendues en ISO par RouterOS 7.24.
 *
 * Voir ticket-expiry-format.ts pour le pourquoi. Ne SUPPRIME rien : on rend
 * seulement les tickets lisibles par le balayage déjà installé, qui décidera
 * lui-même quoi retirer au passage suivant. Un correctif qui supprimerait des
 * comptes directement contournerait les règles du routeur.
 */
export async function rewriteIsoExpiryComments(
  client: RouterOSClient,
  timeoutMs = 30000,
): Promise<ExpiryFormatFixResult> {
  const users = await client
    /* `profile` en plus : reconstruire une date corrompue demande la DURÉE du
       forfait, et seule la ligne dit à quel profil elle appartient. */
    .talk(["/ip/hotspot/user/print", "=.proplist=.id,name,comment,profile"], timeoutMs)
    .catch(() => [] as Record<string, string>[]);
  const profils = await client
    .talk(["/ip/hotspot/user/profile/print", "=.proplist=name,on-login"], timeoutMs)
    .catch(() => [] as Record<string, string>[]);
  const { isoCount, corruptedCount, aReecrire } = inspectExpiryFormats(
    users,
    profileDurationsSeconds(profils),
  );

  let rewritten = 0;
  let failed = 0;
  for (const ligne of aReecrire) {
    try {
      await client.talk(
        ["/ip/hotspot/user/set", `=.id=${ligne.id}`, `=comment=${ligne.to}`],
        timeoutMs,
      );
      rewritten++;
    } catch {
      failed++;
    }
  }
  return { found: isoCount, corrupted: corruptedCount, rewritten, failed };
}

// ── Balayage aveugle à l'horloge ISO ─────────────────────────────────────
import { inspectProfileOnLogin, inspectSweepSchedulers } from "./expiry-sweep-script";
import { ensureOwnerSweep, overwritesSaleOwner, rewriteIsoSalesRecords } from "./mikhmon-sales";

export type SweepRepairResult = {
  /** Balayages trouvés sur le routeur. */
  total: number;
  /** Balayages périmés (aveugles à l'horloge ISO). */
  stale: number;
  /** Réécrits avec succès. */
  repaired: number;
  failed: number;
  /** Profils réparés, pour le compte rendu. */
  profiles: string[];
  /** Scripts `on-login` complétés — la SOURCE des dates illisibles. */
  onLoginRepaired: number;
};

/**
 * Réécrit les scripts de balayage qui ne savent pas lire l'horloge ISO de
 * RouterOS 7.24 (voir expiry-sweep-script.ts).
 *
 * POURQUOI ON RECRÉE AU LIEU DE MODIFIER. La première version faisait un
 * `/system/scheduler/set` — et RouterOS l'a refusé sur les huit
 * planificateurs de HTSPT-TREW :
 *
 *     user's policy does not allow to edit this script
 *
 * Ces lignes appartiennent à `admin` et portent une politique large
 * (reboot, password, sniff, romon). Pour ÉDITER un script, il faut posséder
 * toutes ses politiques ; le compte API ne les a pas — et il ne DOIT pas les
 * avoir, ce serait lui donner le mot de passe et la capture de trafic pour
 * réparer une tâche planifiée.
 *
 * En revanche il a le droit de SUPPRIMER la ligne et d'en poser une neuve,
 * qui hérite de sa propre politique : `ftp,read,write,policy,test,sensitive`.
 * Le balayage n'a besoin que de `write` pour retirer un utilisateur hotspot —
 * la politique étroite suffit, et c'est même préférable.
 *
 * Le nom et l'intervalle d'origine sont repris à l'identique.
 */
export async function repairExpirySweeps(
  client: RouterOSClient,
  timeoutMs = 30000,
): Promise<SweepRepairResult> {
  const schedulers = await client
    .talk(["/system/scheduler/print"], timeoutMs)
    .catch(() => [] as Record<string, string>[]);
  const { total, stale } = inspectSweepSchedulers(schedulers as Record<string, string>[]);

  let repaired = 0;
  let failed = 0;
  const profiles: string[] = [];
  for (const s of stale) {
    try {
      /* Suppression PUIS création : deux noms identiques ne cohabitent pas.
         Si la création échouait après la suppression, le profil se
         retrouverait sans balayage — mais l'ancien ne supprimait déjà rien,
         donc il n'y a rien à perdre. L'échec est compté et rapporté. */
      await client.talk(["/system/scheduler/remove", `=.id=${s.id}`], timeoutMs);
      await client.talk(
        [
          "/system/scheduler/add",
          `=name=${s.name}`,
          `=interval=${s.interval}`,
          `=on-event=${s.script}`,
          `=comment=Monitor Profile ${s.profile}`,
        ],
        timeoutMs,
      );
      repaired++;
      profiles.push(s.profile);
    } catch {
      failed++;
    }
  }
  /* Le `on-login` du profil est l'autre moitié : il ÉCRIT la date à la
     première connexion. Réparer le balayage sans lui, c'est vider une
     baignoire robinet ouvert. */
  const profils = await client
    .talk(["/ip/hotspot/user/profile/print", "=.proplist=.id,name,on-login"], timeoutMs)
    .catch(() => [] as Record<string, string>[]);
  let onLoginRepaired = 0;
  for (const prof of inspectProfileOnLogin(profils as Record<string, string>[]).stale) {
    try {
      await client.talk(
        ["/ip/hotspot/user/profile/set", `=.id=${prof.id}`, `=on-login=${prof.script}`],
        timeoutMs,
      );
      onLoginRepaired++;
    } catch {
      failed++;
    }
  }

  return { total, stale: stale.length, repaired, failed, profiles, onLoginRepaired };
}

// ── Affichage des ventes (revenus) aveugle à l'horloge ISO ───────────────
export type SalesDisplayResult = {
  /** Planificateur qui rend leur owner aux ventes (7.24+) : posé, déjà là, ou non pertinent. */
  ownerSweep: "added" | "present" | "skipped";
  /** Ventes au format ISO trouvées (nom/owner illisibles par les rapports). */
  found: number;
  /** Ventes réécrites au format MikHmon. */
  rewritten: number;
  failed: number;
};

/**
 * L'AUTRE symptôme de l'horloge ISO : les ventes (et donc revenus du jour/mois)
 * qui n'apparaissent plus dans les rapports MikHmon. Même cause que la
 * non-expiration — `$date` rendu « 2026-10-13 » —, autre moitié du script
 * `on-login`, qui écrit chaque vente en `/system script` (voir mikhmon-sales.ts).
 *
 * Deux gestes, repris TELS QUELS du module testé mikhmon-sales.ts :
 *  - `ensureOwnerSweep` (7.24+ seulement, où le contexte `*sys` écrase le
 *    `owner=` : le planificateur le repose) — prévient les ventes FUTURES ;
 *  - `rewriteIsoSalesRecords` — rend lisibles les ventes DÉJÀ enregistrées.
 *
 * Le `on-login` lui-même est déjà corrigé par repairExpirySweeps
 * (patchOnLoginForIsoClock), qui répare du même coup le format de date des
 * ventes à venir. Fonctionne pour n'importe quelle version de MikHmon
 * (laksa19/mikhmonv3 d'origine comme mikhmon-sf-v1).
 */
export async function repairSalesDisplay(
  client: RouterOSClient,
  timeoutMs = 60000,
): Promise<SalesDisplayResult> {
  let ownerSweep: SalesDisplayResult["ownerSweep"] = "skipped";
  try {
    const res = (await client.talk(
      ["/system/resource/print", "=.proplist=version"],
      timeoutMs,
    )) as Record<string, string>[];
    // Le planificateur owner ne sert QUE là où RouterOS écrase le owner (7.24+).
    // Version inconnue → on s'abstient de poser un planificateur inutile ;
    // la réécriture des ventes existantes, elle, reste sans risque.
    if (overwritesSaleOwner(res[0]?.version ?? "")) {
      ownerSweep = await ensureOwnerSweep(client, timeoutMs);
    }
  } catch {
    /* version illisible : on garde ownerSweep="skipped" et on réécrit quand même. */
  }
  const sales = await rewriteIsoSalesRecords(client, timeoutMs);
  return { ownerSweep, found: sales.found, rewritten: sales.rewritten, failed: sales.failed };
}

// ── Services superflus ──────────────────────────────────────────────────────

/**
 * Services que SafeLinkHub éteint d'office, et POURQUOI.
 *
 * Le tri suit une règle simple : on ne coupe que ce dont ni SafeLinkHub, ni le
 * hotspot, ni l'exploitant n'ont besoin — et dont la présence coûte quelque
 * chose. Tout le reste est SIGNALÉ, jamais touché : couper un service dont un
 * routeur du parc dépendrait casserait trente-cinq installations pour en
 * durcir une.
 *
 * Ce qu'on NE coupe pas, et la raison :
 *   api      — l'unique canal par lequel SafeLinkHub pilote le routeur ;
 *   winbox   — l'outil de l'exploitant, et son dernier recours si l'API tombe ;
 *   ftp      — `/export file=` et `/system backup save` en dépendent ;
 *   www      — console d'administration, parfois le seul accès d'un technicien ;
 *   ssh      — canal de secours du relais.
 */
export const SUPERFLUOUS_SERVICES = [
  {
    id: "telnet",
    label: "Telnet",
    path: "/ip/service",
    reason: "Session d'administration en clair — mot de passe lisible sur le réseau.",
  },
  {
    id: "pptp",
    label: "Serveur PPTP",
    path: "/interface/pptp-server/server",
    reason:
      "VPN au chiffrement cassé depuis 2012, et inutilisé ici : le routeur rejoint SafeLinkHub par WireGuard.",
  },
  {
    id: "bandwidth-test",
    label: "Test de débit",
    path: "/tool/bandwidth-server",
    reason:
      "Permet à quiconque possède un compte de saturer la liaison — MikroTik conseille de le laisser éteint.",
  },
] as const;

export type SuperfluousServiceId = (typeof SUPERFLUOUS_SERVICES)[number]["id"];

/** Services signalés mais JAMAIS coupés automatiquement — voir le bloc ci-dessus. */
export const REPORTED_ONLY_SERVICES = ["ftp", "www", "www-ssl", "ssh"] as const;

/**
 * Ce qui reste à éteindre, d'après l'état lu sur le routeur.
 *
 * `enabled` porte l'état de chaque service, `undefined` quand la lecture n'a
 * rien renvoyé : un service qu'on n'a pas su lire n'est pas déclaré actif —
 * sinon le correctif tenterait d'éteindre ce qui l'est déjà, et le rapport
 * annoncerait un durcissement qui n'a pas eu lieu.
 */
export function superfluousServicesToDisable(
  enabled: Partial<Record<SuperfluousServiceId, boolean | undefined>>,
): typeof SUPERFLUOUS_SERVICES[number][] {
  return SUPERFLUOUS_SERVICES.filter((s) => enabled[s.id] === true);
}
