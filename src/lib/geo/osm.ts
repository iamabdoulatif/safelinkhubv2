/** Liens OpenStreetMap : ni clé, ni facturation. Repère posé sur le point, zoom de rue. */
export const osmPointUrl = (lat: number | string, lng: number | string) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

/** Itinéraire vers le point ; le visiteur saisit son départ. */
export const osmDirectionsUrl = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/directions?to=${lat}%2C${lng}#map=16/${lat}/${lng}`;

/** Carte à intégrer dans une iframe, cadrée à environ 300 m autour du point. */
export const osmEmbedUrl = (lat: number, lng: number) => {
  const bbox = [lng - 0.004, lat - 0.002, lng + 0.004, lat + 0.002].map((n) => n.toFixed(6)).join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat}%2C${lng}`;
};
