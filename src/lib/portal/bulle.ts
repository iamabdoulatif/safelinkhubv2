/** 112 px, 1 Ko : dans la page même, elle s'affiche sans internet. */
const PHOTO = "data:image/webp;base64,UklGRqQEAABXRUJQVlA4IJgEAABwGgCdASpwAHAAPrFMoUsnJCMhqxS7gOAWCUMSa+SH/Cz3PbWPoWFyEGtsv5a4X0kw7ltT/jyVZUBr4NmwgQ/oxcO9O7PZsVeYvSFHyPVn/NF3RPv3XvP+5vgLIkVAt+OdfCtuFZFf22ZBjSa0UysStommnBQog0mJCKoIxjLaLec/XC0BEI9waGjh1pK9gJTNi0n25s7OsET/zZ3LUrcVOeBII8KzfjGfWstINW4ZBrexEugLwzvKXVt7mfxtw/K38FLILqb6OOIAJ0ectBDXHQX5LGDEwD9UERVAAMiTu94ghcJ/tTlY/RLnV/yM5K68sP5hM+/RHFQZ8mjS/1Om+/6f7C3vddo7biVHSvHELGf+Q/JnG8fZXpK3SBFC3gwXCbOrejopxc4nAyFA9rp6Too41KmjMBQd7M5YspuanG5RyGRbdCkfGA9KewDD7jFSaec40TvIHTzNSj31J7TMVMem+iCQRI6u0jtuKn96wbNaOuZOVK3SDP/aEmqzBnwjmw2zPfbSTTqiuR6PCLSrUrGDF10Bo61FXn9ba7O2ruxBLm0T7WqxILNzSnYDNLEAsR9Tx0JMLCy7W5MyqoC36bOYLKwvi2Z0TwpBzMfj/QAiGmVGTAK9zO7fnvPgsZldbUGQde546LiRJC6/sdSXWa8w+TqJB+3ULbHsEFm7eg5c0IPj8wWTGrPxkXLx06kVCga0lhR4M5r172lv9iMdvRiUUuUhFLxq2wGS5iKeIF9gJwym38nP6uCNK6604DCEy/+GvWyuhw+nWGbEzTx1hhF87KvzPmiksRjjw1rqHiM26bJejnJAtcs+RGaUJhqB4t0uzP2fkbyTuT+GZhEc+EhfDJt1yaRxhtOvsS9qApd1I/FdlspZnn4/2ZCv9KluEvpOOlRRZfrwzmd0SgOofX+uu1XcpbxF+Vb0Sd7vLU49H6jNdVT+HVxKMNqcmzViu9IyooVvz8VyJYNviUJJ1PkUgetdML2FDyGbWWlrvaAhGM34UdG3sP1kW7PFfobrwRBU+RysCb1vRX4M7+xvTwr3dwxZI9+UxX5lF+DHN24CpkhdqSn1cpSPD+92pMDF08TVLiU+slhkyWB+2RqLuzxS+5OJkovQPYvnYiakPkVYoIlp28vodd5SEdR690Zqa8kwc3H2XwLD2ddsUGtpncUPPxoSQ35MZD1LxDW1tmZryX/cpnOTNeZaL87UlH/J/6Sw9x7W5pG9yLXulbe0ZZEa/VTkURJRWgpOpCHkZHikqhDD8Dq7STJeDGJ6hnlU4glPHFvHrm6++OeXpr8t6cSe+QZgPWaENskQkhIBm6z0GJpC+VSOyODC53+qc+ihOSi/ynjec1k99mL89DovFPvK/Y+RJ0yUk25kjg7jcF07WPtEOISW8Blsi96oPw9feJ5Jtembzs8l5EKi7ye1nD4O1z4OkoUj4bJ0RGVPW1/f9AWb0NycpJg4swaVlig2j4dyZQLlBy5UcWrOOWVBh4nKhg4rHWbXLYTO57QGeRPwM3bqO2Kzln5JYbD7WpPnaei2yUwMM2AdCGbVl0EU6c6VtjCXAAA=";

/**
 * La bulle posée sur le portail : un simple lien vers la page de Noura. ES5,
 * sans dépendance : elle tourne dans la fenêtre Wi-Fi de vieux téléphones.
 * Elle est GRAVÉE dans login.html (photo comprise) : téléchargée, elle manquait
 * dès que ce seul essai échouait, le téléphone n'étant pas encore connecté.
 * À gauche : les boutons d'achat des portails sont à droite et au centre.
 * L'adresse MAC passe après « # » : elle n'est ni envoyée ni journalisée.
 */
export function scriptBulle(appUrl: string, slug: string, routerId: string): string {
  const page = `${appUrl}/portal/noura?${new URLSearchParams({ slug, routerId })}`;
  return `(function(){
if(document.getElementById("slh-noura")) return;
var mac = (window.SLH_PORTAL && window.SLH_PORTAL.mac) || "";
var a = document.createElement("a");
a.id = "slh-noura";
a.href = ${JSON.stringify(page).replace(/</g, "\\u003c")} + "#mac=" + encodeURIComponent(mac);
a.setAttribute("aria-label", "Demander de l'aide à Noura");
a.style.cssText = "position:fixed;left:12px;bottom:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:2147482800;box-sizing:border-box;width:56px;height:56px;border-radius:50%;border:3px solid #D6F344;background:#12301D;box-shadow:0 6px 20px rgba(0,0,0,.35);overflow:hidden;display:block;";
var i = document.createElement("img");
i.src = "${PHOTO}";
i.alt = "";
i.style.cssText = "width:100%;height:100%;max-width:none;object-fit:cover;display:block;";
a.appendChild(i);
document.body.appendChild(a);
})();`;
}

/** Servi à la place quand l'exploitant a coupé Noura : la bulle gravée s'en va aussitôt. */
export const RETIRER_BULLE = `(function(){var a=document.getElementById("slh-noura");if(a)a.parentNode.removeChild(a);})();`;
