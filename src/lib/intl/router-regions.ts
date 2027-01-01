/** Ce que le pays de l'opérateur change sur son MikroTik : domaine Wi-Fi et fuseau horaire. */

/**
 * Noms `configuration.country` de RouterOS, relevés un par un sur 7.25.3.
 * RouterOS ne connaît NI le Bénin, le Mali, le Gabon, la Guinée, le Niger, la
 * Sierra Leone, le Liberia, la Zambie, le Mozambique… Ne jamais les ajouter « au
 * cas où » : il complète les préfixes, et « Niger » devenait « Nigeria ».
 */
export const ROUTEROS_WIFI_COUNTRY: Record<string, string> = {
  CI: "Ivory Coast",
  SN: "Senegal",
  BF: "Burkina Faso",
  TG: "Togo",
  CM: "Cameroon",
  GH: "Ghana",
  NG: "Nigeria",
  KE: "Kenya",
  RW: "Rwanda",
  UG: "Uganda",
  TZ: "Tanzania",
  MW: "Malawi",
  TD: "Chad",
  CF: "Central Africa Republic",
  MR: "Mauritania",
  MA: "Morocco",
  DZ: "Algeria",
  TN: "Tunisia",
  EG: "Egypt",
  ET: "Ethiopia",
  ZA: "South Africa",
  ZW: "Zimbabwe",
  NA: "Namibia",
};

/** Réglage de l'installation automatique quand RouterOS ne connaît pas le pays. */
export const WIFI_COUNTRY_FALLBACK = "US";

/** Nom RouterOS du pays pour un code ISO2, ou undefined si RouterOS ne le connaît pas. */
export function routerOsWifiCountry(iso2: string | null | undefined): string | undefined {
  return ROUTEROS_WIFI_COUNTRY[(iso2 ?? "").trim().toUpperCase()];
}

const TIME_ZONE: Record<string, string> = {
  CI: "Africa/Abidjan", BJ: "Africa/Porto-Novo", SN: "Africa/Dakar", BF: "Africa/Ouagadougou", ML: "Africa/Bamako",
  TG: "Africa/Lome", CM: "Africa/Douala", CG: "Africa/Brazzaville", GA: "Africa/Libreville", CD: "Africa/Kinshasa",
  KE: "Africa/Nairobi", RW: "Africa/Kigali", UG: "Africa/Kampala", SL: "Africa/Freetown", GN: "Africa/Conakry",
  NE: "Africa/Niamey", GW: "Africa/Bissau", GH: "Africa/Accra", NG: "Africa/Lagos", ZM: "Africa/Lusaka",
  TZ: "Africa/Dar_es_Salaam", MW: "Africa/Blantyre", MZ: "Africa/Maputo", TD: "Africa/Ndjamena", CF: "Africa/Bangui",
  MR: "Africa/Nouakchott", LR: "Africa/Monrovia", GM: "Africa/Banjul", CV: "Atlantic/Cape_Verde", GQ: "Africa/Malabo",
  MA: "Africa/Casablanca", DZ: "Africa/Algiers", TN: "Africa/Tunis", LY: "Africa/Tripoli", EG: "Africa/Cairo",
  SD: "Africa/Khartoum", BI: "Africa/Bujumbura", ET: "Africa/Addis_Ababa", SO: "Africa/Mogadishu", ZA: "Africa/Johannesburg",
  ZW: "Africa/Harare", MG: "Indian/Antananarivo", BW: "Africa/Gaborone", NA: "Africa/Windhoek", AO: "Africa/Luanda",
};

export function routerTimeZone(iso2: string | null | undefined): string | undefined {
  return TIME_ZONE[(iso2 ?? "").trim().toUpperCase()];
}
