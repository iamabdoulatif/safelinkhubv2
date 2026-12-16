import {
  CLOUD_CONTAINER_PREFIX,
  cloudMikhmonDomain,
  cloudMikhmonPort,
  orphanCloudContainers,
  parseBoundCloudPorts,
  routerCloudSlug,
  routerIdFromContainerName,
} from "./mikhmon-cloud-domain";
import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routerMikhmonCloudInstances, routers } from "@/lib/db/schema";
import { decryptSecret } from "./crypto";
import { runOnRelay } from "./relay";
import { buildMikhmonConfigPhp } from "./mikhmon-session";
import { getOrCreateMikhmonAdminPassword } from "./mikhmon-admin-password";
import { MIKHMON_EDITIONS, parseEdition, type MikhmonEditionId } from "./mikhmon-editions";

type CloudRouter = {
  id: string;
  name: string;
  tunnelIp: string;
  username: string;
  password: string;
  hotspotName: string;
  dnsName: string;
  /** Mot de passe d'ouverture de MikHmon (jamais le « 1234 » d'usine :
   * l'instance cloud est joignable depuis Internet). */
  mikhmonAdminPassword?: string;
};

type ExistingCloudInstance = {
  domain: string;
  containerName: string;
  localPort: number;
  status: string;
  edition?: string;
};

type CloudRunner = (command: string) => Promise<string>;

export type CloudMikhmonInstance = {
  domain: string;
  containerName: string;
  localPort: number;
  status: "active";
  edition: MikhmonEditionId;
};

const CLOUD_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/* Le relais exécute ces commandes sous le compte `relay`, qui n'appartient PAS
   au groupe docker : `docker …` y échoue par « permission denied … docker.sock ».
   Il a en revanche sudo sans mot de passe, comme le reste des commandes
   privilégiées du relais (`sudo wg show`, `sudo bash -s`). On passe donc par
   sudo ici aussi, plutôt que d'ajouter `relay` au groupe docker : cela lui
   ouvrirait un second chemin vers root, permanent et silencieux, alors que
   sudo laisse une trace dans les journaux. */
const DOCKER = "sudo docker";

function shellArg(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function containerNameFor(routerId: string): string {
  const compactId = routerId.replace(/-/g, "").toLowerCase();
  if (!/^[a-z0-9]{16,64}$/.test(compactId)) {
    throw new Error("Router id cannot produce a safe cloud container name.");
  }
  return `slh-mikhmon-${compactId}`;
}

/* Volume nommé du conteneur, monté sur /src/src (code ET données : config.php,
   secret.key.php, sellers_config.php, logs/, voucher/). Même convention que les
   instances migrées à la main sur le relais le 2026-11-21 : `<conteneur>-src`.
   Sans lui, toute recréation du conteneur effaçait sessions, ventes et logs. */
function cloudVolumeFor(containerName: string): string {
  return `${containerName}-src`;
}


/** Nom de session affiché dans MikHmon — le même que sur les routeurs à conteneur. */
export const CLOUD_SESSION_NAME = "SafeLinkHub";

/**
 * Pose la session MikHmon dans le conteneur du relais.
 *
 * L'image ne sait pas se pré-remplir : sans cette écriture, l'exploitant tombe
 * sur « Nouveau routeur » et doit ressaisir à la main l'IP, le compte API, le
 * nom du hotspot et le DNS — que SafeLinkHub connaît déjà. C'est exactement ce
 * que fait déjà l'auto-setup des routeurs à conteneur ; on réutilise SON
 * constructeur (buildMikhmonConfigPhp) pour que les deux chemins ne puissent
 * pas diverger, mot de passe chiffré compris.
 *
 * Le fichier transite en base64 : le PHP produit contient des apostrophes et
 * des dollars, qu'un here-doc de shell mal cité corromprait en silence.
 */
async function writeCloudMikhmonSession(
  run: CloudRunner,
  containerName: string,
  router: CloudRouter,
): Promise<void> {
  const contenu = buildMikhmonConfigPhp(CLOUD_SESSION_NAME, {
    // L'instance vit sur le relais : elle joint le routeur par son IP de
    // tunnel, jamais par l'adresse du hotspot (injoignable depuis le VPS).
    ip: router.tunnelIp,
    user: router.username,
    pass: router.password,
    hotspot: router.hotspotName,
    dns: router.dnsName,
    currency: "fcfa",
    autoload: 10,
    iface: 1,
    infolp: "",
    idle: "disable",
    livereport: "enable",
    adminPassword: router.mikhmonAdminPassword,
  });
  const b64 = Buffer.from(contenu, "utf8").toString("base64");
  await run(
    `${DOCKER} exec ${shellArg(containerName)} sh -c ${shellArg(
      `echo ${b64} | base64 -d > /src/src/include/config.php`,
    )}`,
  );
}

export async function provisionCloudMikhmon(input: {
  router: CloudRouter;
  existing: ExistingCloudInstance | null;
  usedPorts: readonly number[];
  baseDomain: string;
  /** Sous-domaine choisi. Absent = celui dérivé du nom et de l'identifiant. */
  slug?: string;
  /** v6 ou v7 — décide l'image. Absent = v7, l'édition historique. */
  edition?: MikhmonEditionId;
  image?: string;
  /** Réseau Docker où Traefik découvre les conteneurs. */
  traefikNetwork?: string;
  run: CloudRunner;
}): Promise<CloudMikhmonInstance> {
  /* Une instance déjà là est REPOSÉE, pas seulement redémarrée : la session est
     réécrite depuis la base à chaque activation. C'est ce qui donne au bouton
     sa valeur de réparation — une instance créée avant ce correctif, ou dont
     quelqu'un a cassé les réglages à la main, revient d'un clic. Les valeurs
     viennent de SafeLinkHub, seule source de vérité pour ce routeur. */
  if (input.existing) {
    if (input.existing.status !== "active") {
      await input.run(`${DOCKER} start ${shellArg(input.existing.containerName)}`);
    }
    await writeCloudMikhmonSession(input.run, input.existing.containerName, input.router);
    /* On repose l'édition DÉJÀ EN PLACE, jamais celle demandée : changer de
       MikHmon sous les pieds de l'exploitant lui donnerait une autre interface
       et des sessions illisibles. Changer d'édition passe par une suppression
       puis une nouvelle activation. */
    return {
      domain: input.existing.domain,
      containerName: input.existing.containerName,
      localPort: input.existing.localPort,
      status: "active",
      edition: parseEdition(input.existing.edition),
    };
  }

  /* Le slug choisi PRIME, mais il est déjà validé par normalizeCustomSlug côté
     appelant ; cloudMikhmonDomain le revalide de toute façon avant d'écrire
     quoi que ce soit dans une règle Traefik. */
  const slug = input.slug ?? routerCloudSlug(input.router.name, input.router.id);
  const domain = cloudMikhmonDomain(slug, input.baseDomain);
  const containerName = containerNameFor(input.router.id);

  /* ON RETIRE D'ABORD UN ÉVENTUEL HOMONYME.
     Le nom vient de l'identifiant du routeur : arrivé ici, la base n'a AUCUNE
     instance pour lui, donc un conteneur portant ce nom ne peut être qu'un
     orphelin. Deux chemins en produisaient — un provisionnement interrompu
     après `docker run` (la ligne n'est écrite qu'à la toute fin), et une
     suppression de routeur qui laissait le conteneur sur le relais. Sans ce
     nettoyage, `docker run` répondait « container name is already in use » et
     la recréation était définitivement bloquée : l'écran proposait un bouton
     qui ne pouvait plus aboutir.
     `-f` parce qu'un orphelin peut tourner, et `|| true` parce que l'absence
     de conteneur est le cas NORMAL — la commande ne doit pas échouer pour ça.
     AVANT le choix du port : si l'homonyme en tenait un, il est rendu. */
  await input.run(`${DOCKER} rm -f ${shellArg(containerName)} 2>/dev/null || true`);

  /* Le port libre se décide d'après la base ET d'après Docker. Un orphelin
     d'un AUTRE nom — routeur supprimé pendant que le relais était injoignable,
     instance d'avant le nettoyage à la suppression — n'a plus de ligne mais
     tient toujours son port : la base seule le croit libre, et `docker run`
     répond « Bind for 127.0.0.1:20001 failed: port is already allocated »
     (HSPT-BELIKORO). `-a` pour compter aussi un conteneur créé mais jamais
     démarré ; `|| true` parce qu'un relais qui ne répond pas ne doit pas faire
     échouer la provision ici — elle échouera plus loin, avec la vraie erreur. */
  const bound = parseBoundCloudPorts(
    await input.run(`${DOCKER} ps -a --format '{{.Ports}}' 2>/dev/null || true`),
  );
  const localPort = cloudMikhmonPort([...input.usedPorts, ...bound]);
  const edition = input.edition ?? "v7";
  // `image` reste prioritaire : elle sert à épingler une version en secours.
  const image = input.image ?? MIKHMON_EDITIONS[edition].image;

  /* Le TLS des sous-domaines est terminé par TRAEFIK, pas par nginx.
   *
   * Le relais fait tourner les deux : nginx sert les redirections sur des
   * ports hauts, Traefik détient 80 et 443. Un vhost nginx en `listen 443`
   * ne pourrait donc jamais se lier — et comme la synchro écrit UN SEUL
   * fichier pour toutes les redirections, un vhost invalide y ferait échouer
   * `nginx -t` et gèlerait la mise à jour de l'ensemble.
   *
   * Traefik, lui, détient déjà le port ET le certificat joker de
   * *.mikhmon.safelinkhub.io, qu'il renouvelle seul via Cloudflare DNS-01.
   * On épingle `tls.domains` sur ce joker plutôt que de laisser le résolveur
   * demander un certificat par routeur : à l'échelle du parc, les quotas
   * Let's Encrypt seraient atteints en quelques dizaines d'instances.
   *
   * La publication sur 127.0.0.1 est conservée : elle ne coûte rien, donne un
   * chemin de diagnostic local et garde son sens à la colonne local_port. */
  /* Le domaine part dans une règle Host() de Traefik et dans un label Docker.
     cloudMikhmonDomain l'a déjà validé, mais la garde reste explicite ici :
     elle vivait dans le vhost nginx qu'on vient de retirer, et une validation
     supprimée « parce qu'elle semblait redondante » est exactement ce qui
     laisse passer une injection le jour où l'appelant change. */
  if (!CLOUD_DOMAIN.test(domain)) {
    throw new Error("Cloud MikHmon instance has an invalid domain.");
  }
  const routerLabel = `mikhmon-${containerNameFor(input.router.id).replace("slh-mikhmon-", "")}`;
  const traefikNetwork = input.traefikNetwork ?? "safelink_safelink_net";
  const args = [
    `${DOCKER} run -d`,
    `--name ${shellArg(containerName)}`,
    "--restart unless-stopped",
    `-v ${shellArg(`${cloudVolumeFor(containerName)}:/src/src`)}`,
    `--network ${shellArg(traefikNetwork)}`,
    `--publish ${shellArg(`127.0.0.1:${localPort}:80`)}`,
    /* Serveur web intégré de PHP en MULTI-WORKER. Sans ça (`php -S` mono-thread
       par défaut), un seul appel RouterOS lent — l'API MikroTik grimpe au-delà
       de 30 s en charge hotspot — fige l'unique worker et TOUT le panneau répond
       en 504 (RUBEN-HSPT). Plusieurs workers gardent la page vivante pendant
       qu'un appel traîne. PHP ≥ 7.4 lit cette variable ; une image plus ancienne
       l'ignore sans dommage. Le chien de garde du cron reste le filet pour un
       panneau quand même figé. */
    `-e ${shellArg("PHP_CLI_SERVER_WORKERS=4")}`,
    `--label ${shellArg("traefik.enable=true")}`,
    `--label ${shellArg(`traefik.docker.network=${traefikNetwork}`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.rule=Host(\`${domain}\`)`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.entrypoints=websecure`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.tls=true`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.tls.certresolver=cloudflare`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.tls.domains[0].main=${input.baseDomain}`)}`,
    `--label ${shellArg(`traefik.http.routers.${routerLabel}.tls.domains[0].sans=*.${input.baseDomain}`)}`,
    `--label ${shellArg(`traefik.http.services.${routerLabel}.loadbalancer.server.port=80`)}`,
    /* AUCUNE variable MIKHMON_MT_* ici. Mesuré dans l'image : les seules
       variables qu'elle lit sont MIKHMON_{BUILD_STAMP,BUILD_VERSION,
       FRAUD_API_KEY,IMAGE_NAME,SECRET_KEY,UPDATE_CHECK,UPDATE_URL}. Les sept
       autres qu'on envoyait ne servaient à rien — et l'une d'elles portait le
       mot de passe du routeur EN CLAIR dans la sortie de `docker inspect`.
       La session se pose par config.php, juste après. */
    shellArg(image),
  ];
  /* `docker run` peut échouer APRÈS avoir créé le conteneur (réseau, port) :
     il reste alors en état « Created », sans ligne en base, et c'est lui qui
     fera échouer la tentative suivante — « name is already in use » — même une
     fois la cause d'origine levée. On ne laisse pas ce débris derrière soi. */
  try {
    await input.run(args.join(" "));
  } catch (cause) {
    await input.run(`${DOCKER} rm -f ${shellArg(containerName)} 2>/dev/null || true`);
    throw cause;
  }
  try {
    await writeCloudMikhmonSession(input.run, containerName, input.router);
  } catch (cause) {
    /* La session n'a pas pu s'écrire : on RETIRE le conteneur avant de
       remonter l'erreur. Le laisser en place, c'est exactement ce qui a créé
       l'orphelin de HSPT-ADJA — un conteneur sans ligne en base, qui bloque
       ensuite toute nouvelle tentative. */
    await input.run(`${DOCKER} rm -f ${shellArg(containerName)} 2>/dev/null || true`);
    throw cause;
  }

  return { domain, containerName, localPort, status: "active", edition };
}

type CloudRouterRecord = {
  id: string;
  name: string;
  tunnelIp: string | null;
  username: string | null;
  passwordEncrypted: string | null;
  lastAutoSetupConfig: unknown;
};

function cloudSessionFromRouter(router: CloudRouterRecord): CloudRouter {
  const baseDomain = process.env.MIKHMON_CLOUD_BASE_DOMAIN;
  if (!baseDomain) throw new Error("MIKHMON_CLOUD_BASE_DOMAIN is not configured.");
  if (!router.tunnelIp) throw new Error("Router has no active VPN tunnel for cloud MikHmon.");
  if (!router.username || !router.passwordEncrypted) {
    throw new Error("Router is missing API credentials for cloud MikHmon.");
  }
  const config = (router.lastAutoSetupConfig ?? {}) as {
    hotspotName?: string;
    dnsName?: string;
    hotspotAddress?: string;
  };
  return {
    id: router.id,
    name: router.name,
    tunnelIp: router.tunnelIp,
    username: router.username,
    password: decryptSecret(router.passwordEncrypted),
    hotspotName: config.hotspotName?.trim() || router.name,
    dnsName: config.dnsName?.trim() || config.hotspotAddress?.trim() || router.name,
  };
}

/** Starts or resumes the one cloud instance owned by an eligible router. */
export async function ensureCloudMikhmonInstance(
  router: CloudRouterRecord,
  edition: MikhmonEditionId = "v7",
  slugChoisi?: string,
) {
  const baseDomain = process.env.MIKHMON_CLOUD_BASE_DOMAIN;
  if (!baseDomain) throw new Error("MIKHMON_CLOUD_BASE_DOMAIN is not configured.");

  const db = getDb();
  const [existing] = await db
    .select()
    .from(routerMikhmonCloudInstances)
    .where(eq(routerMikhmonCloudInstances.routerId, router.id))
    .limit(1);
  const rows = await db
    .select({ localPort: routerMikhmonCloudInstances.localPort })
    .from(routerMikhmonCloudInstances);

  /* Unicité du sous-domaine choisi, AVANT de toucher au relais.
     La colonne est unique, donc la base rattraperait la collision — mais après
     avoir créé le conteneur, et avec une erreur Postgres brute. On vérifie
     seulement pour une PREMIÈRE activation : ensuite le domaine est figé, et
     `existing` court-circuite la provision. */
  if (slugChoisi && !existing) {
    const vise = cloudMikhmonDomain(slugChoisi, baseDomain);
    const [pris] = await db
      .select({ routerId: routerMikhmonCloudInstances.routerId })
      .from(routerMikhmonCloudInstances)
      .where(eq(routerMikhmonCloudInstances.domain, vise))
      .limit(1);
    if (pris) throw new Error(`Le sous-domaine « ${slugChoisi} » est déjà pris.`);
  }

  /* Une nouvelle instance commence par rendre au relais ce que les
     suppressions passées y ont laissé. Best-effort et silencieux : la
     provision ne dépend pas du balayage — depuis que le port se choisit
     d'après Docker, un orphelin ne bloque plus rien, il gaspille. */
  if (!existing) await sweepOrphanCloudMikhmon((command) => runOnRelay(command, 60_000));

  const instance = await provisionCloudMikhmon({
    router: {
      ...cloudSessionFromRouter(router),
      mikhmonAdminPassword: await getOrCreateMikhmonAdminPassword(router.id),
    },
    existing,
    usedPorts: rows.map((row) => row.localPort),
    baseDomain,
    slug: existing ? undefined : slugChoisi,
    edition,
    image: process.env.MIKHMON_CLOUD_IMAGE,
    /* Délai TAILLÉ POUR LE TIRAGE DE L'IMAGE. `runOnRelay` coupe à 15 s par
       défaut, ce qui suffit aux commandes de lecture du relais mais pas à un
       `docker run` qui doit d'abord télécharger MikHmon : la première
       activation d'un relais dont le cache est vide dépasse ce délai, et
       l'application déclarerait l'échec pendant que le conteneur, lui,
       finirait de se créer. */
    run: (command) => runOnRelay(command, 180_000),
  });

  if (existing) {
    await db
      .update(routerMikhmonCloudInstances)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(routerMikhmonCloudInstances.id, existing.id));
    return instance;
  }

  await db.insert(routerMikhmonCloudInstances).values({ routerId: router.id, ...instance });
  return instance;
}

/**
 * Removes the VPS container before deleting the state that exposes it.
 *
 * Le volume de données est CONSERVÉ par défaut : un renommage passe par ici
 * puis recrée le conteneur, qui doit retrouver ses ventes et ses logs. Seule
 * une vraie suppression d'instance passe `purgeData: true`, explicitement.
 */
export async function removeCloudMikhmonInstance(
  routerId: string,
  { purgeData = false }: { purgeData?: boolean } = {},
): Promise<boolean> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(routerMikhmonCloudInstances)
    .where(eq(routerMikhmonCloudInstances.routerId, routerId))
    .limit(1);

  /* Le conteneur se retire par son nom DÉRIVÉ de l'identifiant, ligne en base
     ou pas. La version précédente s'arrêtait à « pas de ligne, rien à faire »
     — or c'est précisément l'état d'un orphelin : la ligne est partie, le
     conteneur est resté. Supprimer le routeur devait alors le laisser une
     seconde fois. `|| true` : l'absence de conteneur est le cas normal. */
  const containerName = containerNameFor(routerId);
  await runOnRelay(`${DOCKER} rm -f ${shellArg(containerName)} 2>/dev/null || true`);
  if (purgeData) {
    await runOnRelay(`${DOCKER} volume rm ${shellArg(cloudVolumeFor(containerName))} 2>/dev/null || true`);
  }
  if (!existing) return false;
  await db.delete(routerMikhmonCloudInstances).where(eq(routerMikhmonCloudInstances.id, existing.id));
  return true;
}

/**
 * Retire du relais les conteneurs MikHmon dont le ROUTEUR n'existe plus.
 *
 * Un orphelin naît quand la suppression d'un routeur n'a pas pu joindre le
 * relais (chemin best-effort : on ne bloque pas la suppression pour ça). Il
 * tient alors un port et sa part de mémoire pour toujours — rien ne revenait
 * le chercher. Ce balayage court avant chaque provision : le prochain routeur
 * qui active son MikHmon nettoie ce que les suppressions ont laissé.
 *
 * Renvoie les noms retirés. Ne lève jamais : un balayage qui échoue ne doit
 * pas empêcher la provision qui le suit.
 */
export async function sweepOrphanCloudMikhmon(
  run: CloudRunner = (command) => runOnRelay(command),
): Promise<string[]> {
  try {
    const noms = (
      await run(`${DOCKER} ps -a --filter ${shellArg(`name=${CLOUD_CONTAINER_PREFIX}`)} --format '{{.Names}}' 2>/dev/null || true`)
    )
      .split("\n")
      .map((n) => n.trim())
      .filter(Boolean);
    if (noms.length === 0) return [];

    const ids = noms.map(routerIdFromContainerName).filter((id): id is string => id !== null);
    const vivants = ids.length
      ? await getDb().select({ id: routers.id }).from(routers).where(inArray(routers.id, ids))
      : [];
    const orphelins = orphanCloudContainers(noms, new Set(vivants.map((r) => r.id)));

    for (const nom of orphelins) {
      await run(`${DOCKER} rm -f ${shellArg(nom)} 2>/dev/null || true`);
    }
    return orphelins;
  } catch {
    return [];
  }
}

/**
 * CHIEN DE GARDE des panneaux MikHmon cloud : relance ceux qui sont « Up » mais
 * ne répondent plus.
 *
 * L'image sert MikHmon avec le serveur web intégré de PHP (`php -S`), qui est
 * MONO-THREAD : une seule requête à la fois. Le tableau de bord sonde le routeur
 * (API RouterOS) par le tunnel toutes les quelques secondes ; si un de ces
 * appels se bloque — tunnel coupé en plein vol, socket API resté à moitié
 * ouvert, lecture sans fin — l'unique worker reste figé dessus et TOUTES les
 * requêtes suivantes attendent indéfiniment. Le conteneur reste « Up » (process
 * vivant, jamais redémarré), mais chaque visite expire en 504. Observé sur
 * RUBEN-HSPT : panneau gelé ~22 h, sans rien pour le détecter ni le relancer.
 *
 * On sonde donc la RACINE `/` de chaque conteneur depuis le relais avec un
 * court délai. Elle répond par une redirection (302) SANS toucher au routeur :
 * un code HTTP = serveur vivant ; aucune réponse = worker figé → on relance. La
 * session vit dans le volume : le redémarrage ne perd rien et ne retélécharge
 * rien. Idempotent (ne relance que le figé), sûr, et SOIGNE AUSSI les conteneurs
 * déjà en place (pas besoin de les recréer). Appelé par le cron de santé.
 *
 * Renvoie les noms relancés. Ne lève jamais.
 */
export async function restartWedgedCloudMikhmon(
  run: CloudRunner = (command) => runOnRelay(command, 90_000),
): Promise<string[]> {
  try {
    // Tout en UN SEUL aller-retour SSH : liste les conteneurs cloud en marche,
    // sonde la racine de chacun sur son port publié, relance les muets.
    // `docker port <c> 80` → « 127.0.0.1:20003 » ; on en tire le port.
    const script =
      `containers=$(${DOCKER} ps --filter name=${CLOUD_CONTAINER_PREFIX} --format '{{.Names}}') || exit 1; ` +
      `for c in $containers; do ` +
      `echo "$c" | grep -Eq '^${CLOUD_CONTAINER_PREFIX}[a-f0-9]{32}$' || continue; ` +
      `p=$(${DOCKER} port "$c" 80 2>/dev/null | grep -oE '[0-9]+$' | head -1); ` +
      `if [ -z "$p" ]; then echo "unbound $c"; continue; fi; ` +
      // On se fie au CODE DE SORTIE de curl, pas à son texte : curl rend 0 pour
      // TOUTE réponse HTTP (302/401/500…) et non-0 sur timeout/refus de
      // connexion — exactement « le serveur a répondu » vs « figé/mort ». (Se
      // fier au corps piégeait : un timeout imprime « 000 » ET « || echo 000 »
      // ajoutait « 000 » → « 000000 », qui n'égalait jamais « 000 ».)
      `if curl -s -o /dev/null -m 5 "http://127.0.0.1:$p/"; then :; ` +
      // Une seconde sonde écarte une saturation passagère du panneau.
      `elif curl -s -o /dev/null -m 5 "http://127.0.0.1:$p/"; then :; ` +
      `elif ${DOCKER} restart "$c" >/dev/null 2>&1; then echo "restarted $c"; ` +
      `else echo "failed $c"; fi; ` +
      `done`;
    const out = await run(`sh -c ${shellArg(script)}`);
    for (const line of out.split("\n")) {
      if (/^(failed|unbound) slh-mikhmon-[a-f0-9]{32}$/.test(line)) console.warn("[mikhmon-cloud]", line);
    }
    return out
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("restarted "))
      .map((l) => l.slice("restarted ".length));
  } catch {
    console.warn("[mikhmon-cloud] Contrôle indisponible sur le relais");
    return [];
  }
}

/**
 * Arrête le conteneur sans rien détruire.
 *
 * `docker stop`, pas `rm` : l'adresse, le port et l'édition restent en base, et
 * la remise en marche ne retélécharge rien. C'est la différence entre
 * « désactiver » et « supprimer », et elle doit se voir dans le code.
 */
export async function stopCloudMikhmonInstance(routerId: string): Promise<boolean> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(routerMikhmonCloudInstances)
    .where(eq(routerMikhmonCloudInstances.routerId, routerId))
    .limit(1);
  if (!existing) return false;

  await runOnRelay(`${DOCKER} stop ${shellArg(existing.containerName)}`, 60_000);
  await db
    .update(routerMikhmonCloudInstances)
    .set({ status: "stopped", updatedAt: new Date() })
    .where(eq(routerMikhmonCloudInstances.id, existing.id));
  return true;
}
