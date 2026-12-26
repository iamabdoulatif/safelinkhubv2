/**
 * Le ménage de nuit, exécuté PAR le routeur : il marche même tunnel coupé.
 *
 * Il ne retire que des restes : tickets périmés depuis la veille au moins et
 * leurs cookies, cookies dont le ticket n'existe plus, planificateurs vides que
 * le script de connexion MikHmon laisse derrière lui quand il est interrompu.
 * Jamais un ticket en stock, en cours ou connecté, ni le journal des ventes.
 *
 * Il double le balayage des profils (expiry-sweep-script.ts), il ne le remplace
 * pas : celui-là coupe à la minute près, celui-ci ramasse ce qui lui a échappé.
 */
import type { RouterOSClient } from "./client";

export const MENAGE_SCRIPT = "slh-menage";
export const MENAGE_TACHE = "slh-menage-auto";
const DROITS = "read,write,test";

/* Les variables ne portent jamais le nom d'une propriété (user, name, comment) :
   dans un « find », RouterOS les confondrait. ponytail: 2 000 tickets par nuit,
   le reste la nuit suivante, pour ne pas occuper un petit processeur. */
export const MENAGE_SOURCE = `:local cle do={
  :local c [:tostr $1]
  :if ([:pick $c 4 5] = "-" and [:pick $c 7 8] = "-") do={ :return [:tonum ([:pick $c 0 4] . [:pick $c 5 7] . [:pick $c 8 10])] }
  :if ([:pick $c 3 4] = "/" and [:pick $c 6 7] = "/") do={
    :local p [:find "janfebmaraprmayjunjulaugsepoctnovdec" [:pick $c 0 3]]
    :if ([:typeof $p] = "num") do={
      :local m (($p / 3) + 1)
      :if ($m < 10) do={ :set m ("0" . $m) }
      :return [:tonum ([:pick $c 7 11] . $m . [:pick $c 4 6])]
    }
  }
  :return 0
}
:local auj [$cle [/system clock get date]]
:if ([:typeof $auj] != "num" or $auj < 20260101) do={
  :log warning "slh-menage: horloge du routeur fausse, rien n'est retire"
} else={
  :local avant [/system resource get free-hdd-space]
  :local nt 0
  :local nc 0
  :local np 0
  :foreach i in=[/ip hotspot user find where dynamic=no and disabled=no and comment~"^(20[0-9][0-9]-[0-9][0-9]-|[a-z][a-z][a-z]/[0-9][0-9]/20)"] do={
    :if ($nt < 2000) do={
      :do {
        :local note [:tostr [/ip hotspot user get $i comment]]
        :local n [:len $note]
        :local k 0
        :if (($n = 19 or $n = 20) and [:pick $note ($n - 6) ($n - 5)] = ":" and [:pick $note ($n - 3) ($n - 2)] = ":") do={ :set k [$cle $note] }
        :if ([:typeof $k] = "num" and $k > 20200101 and $k < $auj) do={
          :local code [/ip hotspot user get $i name]
          :if ([:len [/ip hotspot active find where user=$code]] = 0) do={
            /ip hotspot user set $i disabled=yes
            :if ([:len [/ip hotspot active find where user=$code]] = 0 and [:tostr [/ip hotspot user get $i comment]] = $note) do={
              /ip hotspot user remove $i
              /ip hotspot cookie remove [find where user=$code]
              :set nt ($nt + 1)
              :if (($nt / 25) * 25 = $nt) do={ :delay 200ms }
            } else={
              /ip hotspot user set $i disabled=no
            }
          }
        }
      } on-error={}
    }
  }
  :if ([:len [/ip hotspot profile find where use-radius=yes]] = 0) do={
    :local vus 0
    :foreach i in=[/ip hotspot cookie find] do={
      :do {
        :local code [/ip hotspot cookie get $i user]
        :if ([:len $code] > 0 and [:pick $code 0 2] != "T-" and [:len [/ip hotspot user find where name=$code]] = 0) do={
          /ip hotspot cookie remove $i
          :set nc ($nc + 1)
        }
      } on-error={}
      :set vus ($vus + 1)
      :if (($vus / 50) * 50 = $vus) do={ :delay 100ms }
    }
  }
  :foreach i in=[/system scheduler find where on-event=""] do={
    :do {
      :local k [$cle [/system scheduler get $i start-date]]
      :if ([:typeof $k] = "num" and $k > 20200101 and $k < $auj) do={
        /system scheduler remove $i
        :set np ($np + 1)
      }
    } on-error={}
  }
  :local apres [/system resource get free-hdd-space]
  :log info ("slh-menage: " . $nt . " tickets perimes, " . $nc . " cookies orphelins, " . $np . " planificateurs vides retires ; stockage libre " . ($avant / 1048576) . " Mo -> " . ($apres / 1048576) . " Mo")
}`;

const enChaine = (script: string) => `"${script.replace(/[\\"$]/g, "\\$&").replace(/\n/g, "\\n")}"`;

/**
 * À coller dans New Terminal (WinBox) : pose le script, l'heure, et le lance.
 * Le script tient sur UNE ligne : collé ligne par ligne, il s'exécuterait par
 * morceaux (vu en 7.20), et un « remove » isolé n'a rien à faire là.
 */
export const MENAGE_RSC = `/system scheduler remove [find where name="${MENAGE_TACHE}"]
/system script remove [find where name="${MENAGE_SCRIPT}"]
/system script add name="${MENAGE_SCRIPT}" policy=${DROITS} comment="safelinkhub-menage" source=${enChaine(MENAGE_SOURCE)}
/system scheduler add name="${MENAGE_TACHE}" start-time=04:40:00 interval=1d policy=${DROITS} comment="safelinkhub-menage" on-event="/system script run ${MENAGE_SCRIPT}"
/system script run ${MENAGE_SCRIPT}
/log print where message~"^slh-menage:"
`;

const UNITES = { "": 1 / 1_048_576, B: 1 / 1_048_576, KiB: 1 / 1024, MiB: 1, GiB: 1024 };

/** Les trois plus gros fichiers d'au moins 1 Mo : ce qui remplit vraiment un stockage. On les nomme, on n'y touche pas. */
export function grosFichiers(rows: readonly Record<string, string>[]): string[] {
  return rows
    .map((r) => {
      const m = /^([\d.]+)(B|KiB|MiB|GiB)?$/.exec(r.size ?? "");
      return { nom: r.name, mo: m ? Number(m[1]) * UNITES[(m[2] ?? "") as keyof typeof UNITES] : 0 };
    })
    .filter((f) => f.mo >= 1)
    .sort((a, b) => b.mo - a.mo)
    .slice(0, 3)
    .map((f) => `${f.nom} (${Math.round(f.mo)} Mo)`);
}

/** Pose (ou remet à jour) le ménage, le lance, et rend son compte rendu. */
export async function installerMenage(client: RouterOSClient): Promise<string> {
  for (const [menu, nom] of [["/system/scheduler", MENAGE_TACHE], ["/system/script", MENAGE_SCRIPT]]) {
    for (const row of await client.talk([`${menu}/print`, `?name=${nom}`, "=.proplist=.id"], 20_000)) await client.talk([`${menu}/remove`, `=.id=${row[".id"]}`], 20_000);
  }
  await client.talk(["/system/script/add", `=name=${MENAGE_SCRIPT}`, `=policy=${DROITS}`, "=comment=safelinkhub-menage", `=source=${MENAGE_SOURCE}`], 20_000);
  await client.talk(
    ["/system/scheduler/add", `=name=${MENAGE_TACHE}`, "=start-time=04:40:00", "=interval=1d", `=policy=${DROITS}`, "=comment=safelinkhub-menage", `=on-event=/system script run ${MENAGE_SCRIPT}`],
    20_000,
  );
  await client.talk(["/system/script/run", `=number=${MENAGE_SCRIPT}`], 80_000);
  const lignes = await client.talk(["/log/print", "=.proplist=message"], 30_000).catch(() => []);
  return lignes.findLast((l) => l.message?.startsWith("slh-menage: "))?.message.slice("slh-menage: ".length) ?? "";
}
