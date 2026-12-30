import type { RouterOSClient } from "./client";
import { expiredTickets, ticketsParProfil } from "./expired-tickets";
import { parseHotspotProfilePlan } from "./hotspot-profile-import";
import { detectUplinkInterface } from "./router-lock";

/**
 * Les yeux de l'agent sur un MikroTik : des LECTURES choisies ici, par sujet.
 * Le modèle nomme un sujet, jamais une commande. Les colonnes sont énumérées
 * (.proplist) : aucun mot de passe, aucune clé Wi-Fi ne quitte le routeur.
 */
export const SUJETS = {
  systeme: "charge, mémoire, stockage, version, durée de marche, heure, nombre de tickets et de tickets expirés",
  journal: "dernières lignes utiles du journal du routeur",
  interfaces: "ports et liaisons : actifs, coupés, volumes, nombre de coupures",
  internet: "arrivée internet, passerelle, DNS, test de ping",
  hotspot: "serveur hotspot, portail, clients connectés, forfaits et leurs limites",
  tickets: "nombre de tickets par profil (forfait) : total, jamais utilisés, en cours, expirés, avec prix et durée",
  wifi: "réseaux Wi-Fi, canaux, appareils associés",
  dhcp: "serveurs DHCP, baux, réserves d'adresses",
  mikhmon: "conteneur MikHmon, redirections, son journal",
  debit: "trafic instantané du lien internet, files d'attente, fasttrack",
  taches: "planificateurs : expiration des tickets, sauvegardes, scripts",
} as const;
export type Sujet = keyof typeof SUJETS;

type Row = Record<string, string>;
/** Adresses qui n'apprennent rien sur un client : privées, et DNS publics connus. */
const NEUTRE = /^(10|127|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^(1\.1\.1\.1|1\.0\.0\.1|8\.8\.8\.8|8\.8\.4\.4|9\.9\.9\.9)$/;

/** Les secrets d'une configuration : password=…, private-key=… */
export const masquerCles = (texte: string) => texte.replace(/\b(password|passphrase|secret|[a-z-]*key)=("[^"]*"|\S+)/gi, "$1=masqué");

/** Retire ce qui identifie un client avant l'envoi au modèle. */
export function masquer(texte: string): string {
  return masquerCles(texte)
    // Adresse MAC : la fin suffit à reconnaître un appareil d'une ligne à l'autre.
    .replace(/\b(?:[0-9A-F]{2}:){5}([0-9A-F]{2})\b/gi, "MAC…$1")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "e-mail masqué")
    // « 4jfocqkq (10.0.3.2): logged in » : un code de ticket vaut de l'argent.
    .replace(/(^|\s)([\w.@+-]{4,})(?= \(\d+\.\d+\.\d+\.\d+\):)/g, (_, avant: string, code: string) =>
      code.startsWith("MAC…") ? avant + code : `${avant}…${code.slice(-3)}`,
    )
    .replace(/\b(user|login failure for user) ([\w.@+-]{6,})(?= )/gi, (tout, mot: string, nom: string) =>
      /^(admin|safelinkhub-api|mikhmon)$/i.test(nom) ? tout : `${mot} …${nom.slice(-3)}`,
    )
    .replace(/\+?\d{8,15}\b/g, "numéro masqué")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, (ip) => (/^10\.6[67]\./.test(ip) ? "IP du tunnel" : NEUTRE.test(ip) ? ip : "IP publique"));
}

export const masquerObjet = <T>(objet: T): T => JSON.parse(masquer(JSON.stringify(objet)));

const mo = (octets?: string) => (octets && Number.isFinite(Number(octets)) ? `${Math.round(Number(octets) / 1048576)} Mo` : undefined);
const oui = (v?: string) => (v === undefined ? undefined : v === "true");

/** Lignes répétées regroupées (« ×12 ») : un journal de panne dit la même chose cent fois. */
export function resumerJournal(rows: Row[], max = 40): string[] {
  const lignes: { texte: string; heure: string; n: number }[] = [];
  for (const r of rows) {
    // RouterOS 7 recopie la commande passée : « user added by … (*1 = /ip hotspot user add … password=…) ».
    const message = (r.message ?? "").replace(/\s*\([^()]*=\s*\/.*$/, "");
    const texte = masquer(`[${r.topics ?? ""}] ${message}`).slice(0, 220);
    const vue = lignes.find((l) => l.texte === texte);
    if (vue) {
      vue.n++;
      vue.heure = r.time ?? vue.heure;
      continue;
    }
    lignes.push({ texte, heure: r.time ?? "", n: 1 });
  }
  return lignes.slice(-max).map((l) => `${l.heure} ${l.texte}${l.n > 1 ? ` ×${l.n}` : ""}`.trim());
}

export async function observerRouteur(client: RouterOSClient, sujets: Sujet[]): Promise<Record<string, unknown>> {
  /* Une lecture refusée (menu absent, droit manquant) rend une liste vide : le
     reste du sujet garde sa valeur. */
  const lire = (menu: string, colonnes: string, ...filtres: string[]): Promise<Row[]> =>
    client.talk([`${menu}/print`, `=.proplist=${colonnes}`, ...filtres], 12_000).catch(() => []);

  const lecteurs: Record<Sujet, () => Promise<unknown>> = {
    async systeme() {
      const [r] = await lire("/system/resource", "uptime,version,board-name,cpu-load,cpu-count,free-memory,total-memory,free-hdd-space,total-hdd-space");
      const [h] = await lire("/system/clock", "date,time,time-zone-name");
      const [ntp] = await lire("/system/ntp/client", "enabled,status");
      // Pas le journal des ventes : 1 à 45 s de lecture, et la suite expirait avec lui.
      const tickets = await lire("/ip/hotspot/user", "comment,dynamic,default");
      const cookies = await lire("/ip/hotspot/cookie", ".id");
      return {
        modele: r?.["board-name"], version: r?.version, allume_depuis: r?.uptime, cpu_pourcent: r?.["cpu-load"], coeurs: r?.["cpu-count"],
        memoire_libre: mo(r?.["free-memory"]), memoire_totale: mo(r?.["total-memory"]),
        gardes_en_memoire: { tickets: tickets.length, tickets_expires: expiredTickets(tickets, h)?.length ?? "inconnu : horloge du routeur fausse", cookies_hotspot: cookies.length },
        stockage_libre: mo(r?.["free-hdd-space"]), stockage_total: mo(r?.["total-hdd-space"]),
        heure_du_routeur: h && `${h.date} ${h.time} (${h["time-zone-name"]})`, heure_reelle_utc: new Date().toISOString(),
        synchro_heure: ntp && { active: oui(ntp.enabled), etat: ntp.status },
      };
    },
    async journal() {
      const log = await lire("/log", "time,topics,message");
      const graves = log.filter((l) => /error|critical|warning/.test(l.topics ?? ""));
      return { graves: resumerJournal(graves, 20), recentes: resumerJournal(log.filter((l) => !graves.includes(l)).slice(-150), 30) };
    },
    async interfaces() {
      const rows = await lire("/interface", "name,type,running,disabled,link-downs,last-link-down-time,rx-byte,tx-byte");
      return rows.slice(0, 40).map((i) => ({
        nom: i.name, type: i.type, active: oui(i.running), coupee_a_la_main: oui(i.disabled), coupures: i["link-downs"],
        derniere_coupure: i["last-link-down-time"], recu: mo(i["rx-byte"]), envoye: mo(i["tx-byte"]),
      }));
    },
    async internet() {
      const dhcp = await lire("/ip/dhcp-client", "interface,status,disabled");
      const routes = await lire("/ip/route", "gateway,active,distance,disabled", "?dst-address=0.0.0.0/0");
      const [dns] = await lire("/ip/dns", "servers,dynamic-servers,allow-remote-requests");
      const ping = await client.talk(["/ping", "=address=1.1.1.1", "=count=4"], 12_000).catch(() => null);
      return {
        client_dhcp: dhcp, routes_par_defaut: routes, dns,
        ping_internet: ping ? { envoyes: ping.at(-1)?.sent, recus: ping.at(-1)?.received, perte_pourcent: ping.at(-1)?.["packet-loss"], temps: ping.at(-1)?.["avg-rtt"] } : "non mesurable avec ce compte",
      };
    },
    async hotspot() {
      const serveurs = await lire("/ip/hotspot", "name,interface,profile,address-pool,disabled,invalid,proxy-status");
      const profils = await lire("/ip/hotspot/profile", "name,hotspot-address,dns-name,login-by,html-directory");
      const actifs = await lire("/ip/hotspot/active", ".id");
      const hotes = await lire("/ip/hotspot/host", "authorized,bypassed");
      const forfaits = await lire("/ip/hotspot/user/profile", "name,rate-limit,shared-users,session-timeout");
      return {
        serveurs, profils: profils.filter((p) => serveurs.some((s) => s.profile === p.name)),
        clients_connectes: actifs.length, appareils_sans_ticket: hotes.filter((h) => h.authorized !== "true" && h.bypassed !== "true").length,
        forfaits: forfaits.slice(0, 40), rappel: "rate-limit = envoi/réception du client",
      };
    },
    async tickets() {
      // Les forfaits d'abord : une lecture expirée rend la connexion inutilisable pour la suite.
      const forfaits = await client.talk(["/ip/hotspot/user/profile/print", "=.proplist=name,on-login,rate-limit,shared-users"], 30_000).catch(() => null);
      const [h] = await lire("/system/clock", "date,time");
      // Pas `lire` : une lecture ratée donnerait « 0 ticket », un faux chiffre.
      const comptes = await client.talk(["/ip/hotspot/user/print", "=.proplist=profile,comment,uptime,disabled,dynamic,default"], 40_000).catch(() => null);
      if (!comptes) return { erreur: "La liste des tickets n'a pas pu être lue. Ne donne aucun chiffre ; propose de réessayer." };
      const parProfil = ticketsParProfil(comptes, h);
      return {
        total: parProfil.reduce((n, p) => n + p.total, 0),
        profils: parProfil.map((p) => {
          const f = forfaits?.find((x) => x.name === p.profil);
          const plan = f && parseHotspotProfilePlan(p.profil, f["on-login"] ?? "");
          return { ...p, prix_fcfa: plan?.priceCents, duree: plan ? `${plan.durationValue} ${plan.durationUnit}` : undefined, debit: f?.["rate-limit"], appareils: f?.["shared-users"] };
        }),
        profils_sans_ticket: forfaits?.map((f) => f.name).filter((n) => n !== "default" && !parProfil.some((p) => p.profil === n)),
        prix_et_durees: forfaits ? undefined : "non lus cette fois",
        rappel: "jamais_utilises = encore en stock ; en_cours = déjà utilisés et encore valables ; expires null = horloge du routeur fausse ; slh-paiement = accès temporaires de paiement, pas des tickets à vendre. Recopie les chiffres, donne chaque profil.",
      };
    },
    async wifi() {
      const champs = "name,configuration.ssid,configuration.country,channel.band,channel.width,channel.skip-dfs-channels,disabled,running,inactive";
      const neuf = await lire("/interface/wifi", champs);
      const associes = await lire(neuf.length ? "/interface/wifi/registration-table" : "/interface/wireless/registration-table", "interface,signal,signal-strength");
      const reseaux = neuf.length ? neuf : await lire("/interface/wireless", "name,ssid,band,channel-width,frequency,country,disabled,running");
      return {
        reseaux, appareils: Object.fromEntries(reseaux.map((r) => [r.name, associes.filter((a) => a.interface === r.name).length])),
        signal_faible: associes.filter((a) => Number.parseInt(a.signal ?? a["signal-strength"] ?? "0", 10) < -75).length,
      };
    },
    async dhcp() {
      const serveurs = await lire("/ip/dhcp-server", "name,interface,address-pool,lease-time,disabled,invalid");
      const baux = await lire("/ip/dhcp-server/lease", "server,status");
      const reserves = await lire("/ip/pool", "name,ranges");
      const pris = await lire("/ip/pool/used", "pool");
      return {
        serveurs: serveurs.map((s) => ({ ...s, baux: baux.filter((b) => b.server === s.name && b.status === "bound").length })),
        reserves: reserves.map((p) => ({ nom: p.name, plage: p.ranges, adresses_prises: pris.filter((u) => u.pool === p.name).length })),
      };
    },
    async mikhmon() {
      const conteneurs = await lire("/container", "name,running,status,stopped,root-dir,interface,start-on-boot");
      const nat = await lire("/ip/firewall/nat", "chain,dst-port,to-addresses,to-ports,disabled,comment", "?action=dst-nat");
      const log = await lire("/log", "time,topics,message");
      return {
        conteneurs, redirections: nat.filter((n) => /mikhmon/i.test(n.comment ?? "") || n["dst-port"] === "8087"),
        journal: resumerJournal(log.filter((l) => /container/.test(l.topics ?? "") || /11\.11\.11\.|mikhmon/i.test(l.message ?? "")), 15),
      };
    },
    async debit() {
      const wan = await detectUplinkInterface(client, 12_000);
      const [t] = wan ? await client.talk(["/interface/monitor-traffic", `=interface=${wan}`, "=once="], 12_000).catch(() => []) : [];
      const files = await lire("/queue/simple", "name,max-limit,disabled,dynamic");
      const fasttrack = await lire("/ip/firewall/filter", "disabled", "?action=fasttrack-connection");
      const mbps = (v?: string) => (v ? `${(Number(v) / 1e6).toFixed(1)} Mbit/s` : undefined);
      return {
        lien_internet: wan, telechargement: mbps(t?.["rx-bits-per-second"]), envoi: mbps(t?.["tx-bits-per-second"]),
        files: files.filter((f) => f.dynamic !== "true").slice(0, 15), files_par_client: files.filter((f) => f.dynamic === "true").length,
        fasttrack_actif: fasttrack.some((f) => f.disabled !== "true"),
      };
    },
    async taches() {
      const rows = await lire("/system/scheduler", "name,interval,next-run,run-count,disabled,on-event");
      return rows.slice(0, 40).map(({ "on-event": script, ...t }) => ({ ...t, fait: script?.replace(/\s+/g, " ").slice(0, 110) }));
    },
  };

  const vu: Record<string, unknown> = {};
  for (const sujet of sujets) vu[sujet] = await lecteurs[sujet]();
  return masquerObjet(vu);
}
