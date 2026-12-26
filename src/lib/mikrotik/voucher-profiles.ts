// Auto-generated from a real MikHmon/RouterOS export (Mamba template).
// Each hotspot user profile encodes its own expiry logic in `on-login`
// (creates a one-shot /system scheduler job that removes the user when
// its voucher duration elapses) plus a companion always-on scheduler job
// that sweeps already-expired users on a fixed interval as a safety net.
export type VoucherProfile = {
  name: string;
  label: string;
  durationCode: string;
  onLogin: string;
  monitorInterval: string;
  monitorOnEvent: string;
  // Limite de débit RouterOS du profil hotspot, format "rx/tx" côté client
  // (rx = upload client, tx = download client), ex. "5M/10M". Optionnel :
  // absent = pas de limite (débit du lien). Rempli par buildVoucherProfile
  // quand l'admin saisit un débit dans l'auto-setup — cf. container-setup.ts
  // (=rate-limit=).
  rateLimit?: string;
  /**
   * Connexions simultanées autorisées pour un même code (`shared-users` du
   * profil hotspot). Absent = 1 (anti-partage, défaut RouterOS). Rempli depuis
   * le réglage org « Appareils par code » (organizations.devicesPerVoucher).
   */
  sharedUsers?: number;
  /**
   * Compte SANS expiration — administrateurs et techniciens de zone.
   *
   * Ce n'est pas « une très longue durée » : c'est l'ABSENCE de la mécanique
   * d'expiration. Un profil normal embarque un `on-login` qui planifie la
   * suppression du compte à l'échéance, plus un planificateur qui balaie les
   * comptes périmés. Un profil illimité n'a ni l'un ni l'autre — rien ne peut
   * donc effacer le compte d'un technicien au mauvais moment.
   */
  unlimited?: boolean;
};

const LABELS: Record<string, { label: string; durationCode: string }> = {
  "05-MINS": { label: "5 minutes", durationCode: "5m" },
  "01-JOUR": { label: "1 jour", durationCode: "1d" },
  "05-JOURS": { label: "5 jours", durationCode: "5d" },
  "01-SEMAINE": { label: "1 semaine", durationCode: "7d" },
  "02-SEMAINES": { label: "2 semaines", durationCode: "14d" },
  "01-MOIS": { label: "1 mois", durationCode: "30d" },
};

/**
 * Les six profils historiques, recopiés d'un export MikHmon réel.
 *
 * Le catalogue EXPORTÉ (VOUCHER_PROFILES) est assemblé plus bas : il y ajoute
 * les profils dérivés par buildVoucherProfile, qui n'est défini qu'après.
 */
const BUNDLED_VOUCHER_PROFILES: VoucherProfile[] = [
  {
    name: "01-JOUR",
    ...LABELS["01-JOUR"],
    onLogin: `:put (",remc,200,1d,200,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="1d"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-200-|-$address-|-$mac-|-1d-|-01-JOUR-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m24s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="01-JOUR" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}
`,
  },
  {
    name: "05-JOURS",
    ...LABELS["05-JOURS"],
    onLogin: `:put (",remc,500,5d,500,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="5d"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-500-|-$address-|-$mac-|-5d-|-05-JOURS-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m27s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="05-JOURS" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}
`,
  },
  {
    name: "01-SEMAINE",
    ...LABELS["01-SEMAINE"],
    onLogin: `:put (",remc,700,7d,700,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="7d"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-700-|-$address-|-$mac-|-7d-|-01-SEMAINE-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m20s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="01-SEMAINE" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}

`,
  },
  {
    name: "02-SEMAINES",
    ...LABELS["02-SEMAINES"],
    onLogin: `:put (",remc,1000,14d,1000,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="14d"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-1000-|-$address-|-$mac-|-14d-|-02-SEMAINES-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m39s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="02-SEMAINES" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}
`,
  },
  {
    name: "01-MOIS",
    ...LABELS["01-MOIS"],
    onLogin: `:put (",remc,2000,30d,2000,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="30d"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-2000-|-$address-|-$mac-|-30d-|-01-MOIS-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m21s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="01-MOIS" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}
`,
  },
  {
    name: "05-MINS",
    ...LABELS["05-MINS"],
    onLogin: `:put (",remc,10,5m,10,,Enable,"); {:local datamitha;:local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);};:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ];:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={ /sys sch add name="$user" disable=no start-date=$date interval="5m"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run];:if ([:pick $exp 10 11] = " ") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 11 19];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);} else={:if ([:pick $exp 2 3] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 3 5];:local bulan [:pick $exp 0 2];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl." ".$jam);};:if ([:pick $exp 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $exp 8 10];:local bulan [:pick $exp 5 7];:local tahun [:pick $exp 0 4];:local bln ($arraybln->$bulan);:local jam [:pick $exp 6 14];:set $exp ($bln."/".$tgl."/".$tahun." ".$jam);};};:local getxp [len $exp]; :if ($getxp = 15) do={ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha ("$d$s$year $t");}; :if ($getxp = 8) do={ /ip hotspot user set comment="$date $exp" [find where name="$user"];:set datamitha "$date $exp";}; :if ($getxp > 15) do={ /ip hotspot user set comment=$exp [find where name="$user"];:set datamitha "$exp";};:local waktu [/system clock get time ];:local macmitha $"mac-address";:local profilemitha [ /ip hotspot user get [/ip hotspot user find where name="$user"] profile];/sys sch remove [find where name="$user"]; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-10-|-$address-|-$mac-|-5m-|-05-MINS-|-$comment" owner="$month$year" source=$date comment=mikhmon}}
`,
    monitorInterval: "2m44s",
    monitorOnEvent: `:local dateint do={:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={:local zero ("0");:return [:tonum ("$year$zero$month$days")];} else={:return [:tonum ("$year$month$days")];}}; :local timeint do={ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }; :local date [ /system clock get date ];:if ([:pick $date 4 5] = "-") do={:local arraybln {"01"="jan";"02"="feb";"03"="mar";"04"="apr";"05"="may";"06"="jun";"07"="jul";"08"="aug";"09"="sep";"10"="oct";"11"="nov";"12"="dec"};:local tgl [:pick $date 8 10];:local bulan [:pick $date 5 7];:local tahun [:pick $date 0 4];:local bln ($arraybln->$bulan);:set $date ($bln."/".$tgl."/".$tahun);}; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="05-MINS" ] do={ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today and $expt < $curtime) or ($expd < $today and $expt > $curtime) or ($expd = $today and $expt < $curtime)) do={ [ /ip hotspot user remove $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}`,
  },
];

/**
 * Lets the admin define their own voucher durations (e.g. "2 jours", "3
 * jours") instead of being limited to the 6 bundled presets above. Rather
 * than re-deriving MikHmon's on-login/expiry-sweep RouterOS scripts from
 * scratch — they're intricate and easy to get subtly wrong — this clones
 * the 01-JOUR preset (itself a real, working MikHmon export) and swaps out
 * its three parameterized spots: the embedded price, the RouterOS
 * scheduler interval, and the profile name used both in the generated
 * script's name and in the expiry-sweep's `where profile=...` filter.
 * Each substitution target is asserted to occur exactly once in the
 * template so a future edit to the 01-JOUR preset can't silently corrupt
 * custom profiles instead of failing loudly here.
 */
const CUSTOM_PROFILE_TEMPLATE = BUNDLED_VOUCHER_PROFILES.find((p) => p.name === "01-JOUR")!;

function replaceOnce(haystack: string, target: string, replacement: string, what: string): string {
  const occurrences = haystack.split(target).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `Voucher profile template changed unexpectedly: expected exactly one "${target}" (${what}), found ${occurrences}.`,
    );
  }
  return haystack.replace(target, replacement);
}

export type DurationUnit = "m" | "h" | "d" | "w" | "mo";

export const DURATION_UNIT_LABELS: Record<DurationUnit, { singular: string; plural: string }> = {
  m: { singular: "minute", plural: "minutes" },
  h: { singular: "heure", plural: "heures" },
  d: { singular: "jour", plural: "jours" },
  w: { singular: "semaine", plural: "semaines" },
  // "mois" is invariable in French — same spelling singular and plural
  // (unlike jour/jours or semaine/semaines), so both forms here are
  // identical on purpose, not a copy-paste oversight.
  mo: { singular: "mois", plural: "mois" },
};

/**
 * Préfixe de code voucher par durée, pour les ventes du portail captif : le
 * client reconnaît la durée achetée directement dans son code (1 jour → "1j…",
 * 4 jours → "4j…", 2 semaines → "2s…", 1 mois → "1m…"). La lettre « m » est
 * réservée au MOIS ; la minute prend "mn" pour éviter la collision.
 */
const DURATION_PREFIX_LETTER: Record<DurationUnit, string> = {
  m: "mn",
  h: "h",
  d: "j",
  w: "s",
  mo: "m",
};

export function voucherCodePrefix(amount: number, unit: DurationUnit): string {
  return `${amount}${DURATION_PREFIX_LETTER[unit]}`;
}

/** "02-JOURS", "12-HEURES", "30-MINUTES", "03-SEMAINES" — matches the bundled presets' naming convention. */
/**
 * Variante d'un profil : « 01-MOIS » + « TV-PC » → « 01-MOIS-TV-PC ».
 *
 * Sans elle, deux forfaits d'un mois destinés à des usages différents (TV/PC
 * et téléphone) porteraient le même nom et l'assistant refuserait le second.
 * Les majuscules et le tiret suivent la convention des profils existants ; le
 * nom sert de clé au forfait synchronisé et voyage dans les scripts RouterOS.
 */
function profileVariantSuffix(variant?: string): string {
  const slug = (variant ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20);
  return slug ? `-${slug}` : "";
}

export function buildCustomProfileName(
  amount: number,
  unit: DurationUnit,
  variant?: string,
): string {
  const { singular, plural } = DURATION_UNIT_LABELS[unit];
  const word = (amount === 1 ? singular : plural).toUpperCase();
  return `${String(amount).padStart(2, "0")}-${word}${profileVariantSuffix(variant)}`;
}

export function buildCustomProfileLabel(
  amount: number,
  unit: DurationUnit,
  variant?: string,
): string {
  const { singular, plural } = DURATION_UNIT_LABELS[unit];
  const suffix = profileVariantSuffix(variant).replace(/^-/, " ");
  return `${amount} ${amount === 1 ? singular : plural}${suffix}`;
}

const UNITE_DITE: [RegExp, DurationUnit][] = [
  [/^mo/, "mo"],
  [/^m/, "m"],
  [/^h/, "h"],
  [/^[dj]/, "d"],
  [/^[ws]/, "w"],
];

/** « 1h=100; 1 jour=500 » → les forfaits dictés à Noura ; `null` si un morceau ne se lit pas. */
export function lireForfaits(texte: string): { duree: number; unite: DurationUnit; prix: number }[] | null {
  const lus = texte.split(/[;\n]+/).filter((m) => m.trim()).map((morceau) => {
    const m = /^\s*(\d+)\s*([a-z]+)\s*[=:]\s*(\d[\d\s]*)\D*$/i.exec(morceau);
    const unite = m && UNITE_DITE.find(([mot]) => mot.test(m[2].toLowerCase()))?.[1];
    return m && unite ? { duree: Number(m[1]), unite, prix: Number(m[3].replace(/\s/g, "")) } : null;
  });
  return lus.length && lus.every((f) => f !== null) ? lus : null;
}

/**
 * RouterOS scheduler intervals only accept w/d/h/m/s — no "month" unit
 * exists at all, and "w" works directly but the bundled presets express
 * weeks in days instead (01-SEMAINE is "7d", not "1w") to match a real
 * MikHmon export, so custom weekly/monthly profiles follow the same
 * day-based convention for consistency rather than mixing units. Months
 * convert at 30 days, matching the bundled "01-MOIS" (30d) preset.
 */
export function buildCustomDurationCode(amount: number, unit: DurationUnit): string {
  if (unit === "w") return `${amount * 7}d`;
  if (unit === "mo") return `${amount * 30}d`;
  return `${amount}${unit}`;
}

/**
 * Déduit une durée depuis le NOM d'un profil voucher, pour RECONSTRUIRE un
 * profil absent d'une sauvegarde (ancienne capture : 0 profil pour des milliers
 * de tickets). Reconnaît les conventions MikHmon et SafeLinkHub, avec ou sans
 * tiret/zéro : « 1MOIS », « 01-MOIS », « 2SEMAINES », « 5JOURS », « 1JOUR »,
 * « 1H », « 3HEURES », « 30MIN », « 05-MINS »… Renvoie null si le nom n'encode
 * pas une durée (ex. « default », « VIP ») — l'appelant pose alors un profil
 * minimal.
 */
export function inferVoucherDuration(
  name: string,
): { amount: number; unit: DurationUnit } | null {
  const s = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const m = /^0*(\d+)([A-Z]+)$/.exec(s);
  if (!m) return null;
  const amount = Number(m[1]);
  if (!amount || amount > 999) return null;
  const u = m[2];
  // Ordre important : « MO » (mois) avant « M » (minute), « MIN » avant « M ».
  const unit: DurationUnit | null = u.startsWith("MO")
    ? "mo"
    : u.startsWith("SEM") || u === "W" || u === "SM"
      ? "w"
      : u.startsWith("J") || u === "D"
        ? "d"
        : u.startsWith("H")
          ? "h"
          : u.startsWith("MIN") || u.startsWith("MINUTE") || u === "M" || u === "MN"
            ? "m"
            : null;
  return unit ? { amount, unit } : null;
}

// Deterministic per-name offset so several custom profiles' expiry-sweep
// schedulers don't all tick at the exact same second — mirrors the
// hand-picked spacing (2m20s–2m44s) the bundled presets already use.
function monitorIntervalFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 1000;
  return `2m${20 + (hash % 30)}s`;
}

export function buildVoucherProfile(opts: {
  name: string;
  label: string;
  durationCode: string; // RouterOS time spec, e.g. "2d", "12h", "30m"
  price?: number;
  // Débit personnalisé (Mbps). Les deux > 0 → rate-limit "uploadM/downloadM"
  // (rx/tx côté client). Sinon pas de limite (débit du lien).
  uploadMbps?: number;
  downloadMbps?: number;
  // Appareils simultanés par code (shared-users). Absent/≤1 → 1 (anti-partage).
  sharedUsers?: number;
}): VoucherProfile {
  const price = opts.price ?? 0;
  const up = opts.uploadMbps;
  const down = opts.downloadMbps;
  const rateLimit =
    up && down && up > 0 && down > 0 ? `${up}M/${down}M` : undefined;

  let onLogin = replaceOnce(
    CUSTOM_PROFILE_TEMPLATE.onLogin,
    ",200,1d,200,",
    `,${price},${opts.durationCode},${price},`,
    "embedded price/duration",
  );
  onLogin = replaceOnce(
    onLogin,
    'interval="1d"',
    `interval="${opts.durationCode}"`,
    "scheduler interval",
  );
  onLogin = replaceOnce(onLogin, "-|-200-|-", `-|-${price}-|-`, "script-name price segment");
  onLogin = replaceOnce(onLogin, "-|-1d-|-", `-|-${opts.durationCode}-|-`, "script-name duration segment");
  onLogin = replaceOnce(onLogin, "-|-01-JOUR-|-", `-|-${opts.name}-|-`, "script-name profile segment");

  const monitorOnEvent = replaceOnce(
    CUSTOM_PROFILE_TEMPLATE.monitorOnEvent,
    'profile="01-JOUR"',
    `profile="${opts.name}"`,
    "expiry-sweep profile filter",
  );

  const sharedUsers = clampDevicesPerVoucher(opts.sharedUsers);
  return {
    name: opts.name,
    label: opts.label,
    durationCode: opts.durationCode,
    onLogin,
    monitorInterval: monitorIntervalFor(opts.name),
    monitorOnEvent,
    rateLimit,
    // Omis quand = 1 pour garder les profils par défaut inchangés (RouterOS
    // met shared-users=1 d'office).
    sharedUsers: sharedUsers > 1 ? sharedUsers : undefined,
  };
}

/**
 * Normalise le réglage « Appareils par code » : entier dans [1, 100], défaut 1.
 * Borne haute = garde-fou contre une saisie absurde qui ouvrirait un code à tout
 * le monde. Partagé par la construction des profils, le réglage org et le
 * balayage parc, pour que la même valeur arrive partout.
 */
export function clampDevicesPerVoucher(n: number | null | undefined): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < 1) return 1;
  return Math.min(v, 100);
}

/**
 * Forfait mensuel dédié aux téléviseurs et ordinateurs.
 *
 * Même mécanique d'expiration que 01-MOIS (30 jours), mais tarif distinct et
 * débit dédié : ces appareils consomment autrement qu'un téléphone, et
 * l'exploitant veut pouvoir les vendre — et les reconnaître dans le journal
 * MikHmon — séparément.
 *
 * Tirets et non barre oblique : le nom sert aussi de nom au planificateur de
 * balayage sur RouterOS, et « / » y était un pari non vérifié sur matériel.
 *
 * PRIX ET DÉBIT SONT INSCRITS DANS LE SCRIPT du profil : le tarif remonte tel
 * quel dans le journal de ventes MikHmon. Pour les changer, c'est ici et
 * nulle part ailleurs — puis relancer l'auto-setup sur les routeurs concernés.
 */
export const TV_PC_MONTH_PROFILE = buildVoucherProfile({
  name: "MOIS-TV-PC",
  label: "1 mois TV/PC — 5 000 XOF",
  durationCode: "30d",
  price: 5000,
  uploadMbps: 10,
  downloadMbps: 10,
});

/**
 * Catalogue posé par l'auto-setup quand l'assistant n'impose pas sa propre
 * liste (voir container-setup : `opts.voucherProfiles ?? VOUCHER_PROFILES`).
 */
export const VOUCHER_PROFILES: VoucherProfile[] = [
  ...BUNDLED_VOUCHER_PROFILES,
  TV_PC_MONTH_PROFILE,
];

/** Nom du profil hotspot des comptes sans expiration. */
export const UNLIMITED_PROFILE_NAME = "ILLIMITE";

/**
 * Profils que « Appareils par code » NE touche PAS lors du balayage parc :
 *  • default / default-trial : profils système RouterOS ;
 *  • slh-paiement (PAYMENT_LANE_PROFILE) : voie de paiement, DOIT rester à
 *    shared-users=1 (session courte sans cookie, cf. payment-lane.ts) ;
 *  • ILLIMITE : comptes admin/technicien, pas des ventes.
 * Littéral "slh-paiement" recopié ici pour garder ce module « plain » (sans
 * importer payment-lane.ts qui tire des dépendances serveur).
 */
const DEVICES_PER_VOUCHER_EXCLUDED = new Set([
  "default",
  "default-trial",
  "slh-paiement",
  UNLIMITED_PROFILE_NAME,
]);

/** Vrai si « Appareils par code » doit poser son shared-users sur ce profil. */
export function profileTakesDevicesPerVoucher(name: string): boolean {
  return !DEVICES_PER_VOUCHER_EXCLUDED.has(name.trim());
}

/**
 * Profil hotspot SANS EXPIRATION, pour les administrateurs et techniciens
 * chargés d'intervenir sur les zones.
 *
 * Volontairement dépourvu d'`on-login` et de planificateur de balayage : ce
 * sont eux qui suppriment un compte à échéance. Un technicien en intervention
 * ne doit pas voir sa session coupée parce qu'un compteur est arrivé au bout,
 * et son compte ne doit pas disparaître du routeur pendant qu'il travaille.
 *
 * Conséquence assumée : ces comptes n'apparaissent pas dans le journal de
 * ventes MikHmon (c'est l'`on-login` qui l'écrit). C'est voulu — ils ne sont
 * pas vendus, et les compter comme des recettes fausserait le revenu.
 */
export function buildUnlimitedProfile(opts: {
  name?: string;
  uploadMbps?: number;
  downloadMbps?: number;
}): VoucherProfile {
  const up = opts.uploadMbps;
  const down = opts.downloadMbps;
  return {
    name: opts.name ?? UNLIMITED_PROFILE_NAME,
    label: "Illimité",
    durationCode: "",
    onLogin: "",
    monitorInterval: "",
    monitorOnEvent: "",
    rateLimit: up && down && up > 0 && down > 0 ? `${up}M/${down}M` : undefined,
    unlimited: true,
  };
}
