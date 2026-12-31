import { access, readdir, readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/* Hero « Du premier port au dernier village » : film 3D piloté au scroll
 * (séquence d'images à la souris), vidéo au doigt, affiche en mouvement réduit. */

const MEDIA = "public/landing/port-village-v2";

test("chaque fichier du film annoncé par le hero existe", async () => {
  const hero = await read("src/components/landing/Hero.tsx");
  assert.match(hero, new RegExp(`MEDIA = "/${MEDIA.replace("public/", "")}"`));
  const count = Number(hero.match(/frameCount:\s*(\d+)/)?.[1]);
  const frames = (await readdir(new URL(`../${MEDIA}/frames/`, import.meta.url))).filter((f) => f.endsWith(".webp")).sort();
  assert.equal(frames.length, count, "nombre d'images ≠ frameCount");
  assert.equal(frames[0], "001.webp");
  assert.equal(frames.at(-1), `${count}.webp`);
  const sharp = (await readdir(new URL(`../${MEDIA}/4k/`, import.meta.url))).filter((f) => f.endsWith(".webp")).sort();
  assert.deepEqual(sharp, frames.filter((_, i) => i % 2 === 0), "une image sur deux en 4K");
  for (const f of ["poster.webp", "film.mp4", "film.webm", "film-720.mp4", "film-720.webm"]) {
    await access(new URL(`../${MEDIA}/${f}`, import.meta.url));
  }
});

test("les hologrammes ont leur modèle, restent derrière le contenu et respectent le visiteur", async () => {
  const [holo, engine] = await Promise.all([read("src/components/landing/Hologram.tsx"), read("src/components/landing/hologram-engine.ts")]);
  const models = [...holo.matchAll(/^  (\w+): \{ yaw/gm)].map((m) => m[1]);
  assert.ok(models.length >= 5);
  for (const model of models) {
    const bin = await readFile(new URL(`../public/landing/hologrammes-v1/${model}.bin`, import.meta.url));
    const size = bin.readUInt32LE(0);
    const head = JSON.parse(bin.subarray(4, 4 + size).toString());
    assert.equal(bin.length, 4 + size + head.n * 16, `${model} : fichier tronqué`);
    assert.ok(head.pieces.length <= 24, `${model} : trop de pièces pour le shader`);
    assert.ok(bin.length < 130_000, `${model} : trop lourd pour un téléphone`);
  }
  assert.match(holo, /aria-hidden="true"/);
  assert.match(holo, /pointer-events-none/);
  assert.match(holo, /saveData\) return/);
  assert.match(holo, /prefers-reduced-motion: reduce/);
  assert.match(engine, /document\.hidden/); // rien ne tourne hors écran ni onglet caché
});

test("les blocs posés sur un hologramme sont transparents", async () => {
  const css = await read("src/app/globals.css");
  assert.match(css, /\.sur-holo \.slate-card, \.sur-holo \.bloc \{ background: transparent; \}/);
  for (const f of ["ResellerSection", "Testimonials", "FaqSection"]) {
    const source = await read(`src/components/landing/${f}.tsx`);
    assert.match(source, /sur-holo[^"]*"/, f);
    assert.match(source, /<HologramBackdrop/, f);
  }
});

test("la barre cookies ne bloque pas la page", async () => {
  const bar = await read("src/components/consent/CookieConsent.tsx");
  assert.doesNotMatch(bar, /aria-modal|inset-0/);
  assert.match(bar, /role="region"/);
});

test("le film respecte le mouvement réduit et ne capte pas les lecteurs d'écran", async () => {
  const [film, css] = await Promise.all([read("src/components/landing/ScrollFilm.tsx"), read("src/app/globals.css")]);
  assert.match(film, /"use client"/);
  assert.match(film, /prefers-reduced-motion: reduce/);
  // Mouvement réduit ou économie de données : l'affiche, ni scrub ni vidéo.
  assert.match(film, /nextMode: Mode = reduced \|\| saveData \? "poster"/);
  assert.match(film, /setMode\(nextMode\)/);
  assert.match(film, /<canvas ref=\{canvasRef\} aria-hidden="true"/);
  // Le texte vit dans le HTML, jamais dans les images générées.
  assert.doesNotMatch(film, /fillText/);
  // Scrub réservé à la souris sur écran paysage : au doigt (iPad en paysage
  // compris), le film est empilé sous le texte. Même condition en CSS et en JS.
  const device = "(min-width: 1024px) and (orientation: landscape) and (pointer: fine)";
  assert.ok(film.includes(`matchMedia("${device}")`));
  assert.ok(css.includes(`@custom-variant film (@media ${device});`));
  assert.match(film, /film:absolute/);
  // Aucun détournement de la molette : le défilement reste celui du navigateur.
  assert.doesNotMatch(film, /preventDefault|"wheel"|scrollTo\(/);
  // Formulaire masqué = hors clavier ; vidéo = pause accessible et arrêt hors écran.
  assert.match(film, /inert=\{!opening\}/);
  assert.match(film, /aria-label=\{playing \? labels\.pause : labels\.play\}/);
  assert.match(film, /IntersectionObserver/);
});

test("le hero garde ses chiffres réels, sa capture e-mail et les constructeurs", async () => {
  const hero = await read("src/components/landing/Hero.tsx");
  for (const key of ["routers", "sessions", "trial", "mobileMoney"]) {
    assert.match(hero, new RegExp(`t\\.cards\\.${key}\\b`), `chiffre manquant : ${key}`);
  }
  // Un volume absent est MASQUÉ plutôt qu'affiché à zéro.
  assert.match(hero, /\.filter\(\(c\) => c\.value !== undefined\)/);
  assert.match(hero, /action=\{localeHref\("\/auth\/register", locale\)\}/);
  assert.match(hero, /<VendorMarquee dict=\{dict\} \/>/);
});

test("les phrases du film sont traduites", async () => {
  const [{ fr }, { en }] = await Promise.all([import("../src/lib/i18n/fr.ts"), import("../src/lib/i18n/en.ts")]);
  const { STAGE_STARTS } = await import("../src/components/landing/film-timeline.ts");
  for (const dict of [fr, en]) assert.equal(dict.hero.film.length, STAGE_STARTS.length, "une légende par étape du film");
  assert.deepEqual(Object.keys(fr.hero.filmUi), Object.keys(en.hero.filmUi));
  assert.notEqual(fr.hero.film[0].title, en.hero.film[0].title);
  assert.equal(fr.controlRoom.cockpit.vendors.length, en.controlRoom.cockpit.vendors.length);
});

test("la landing nomme les vrais menus de la console", async () => {
  for (const locale of ["fr", "en"]) {
    const dict = (await import(`../src/lib/i18n/${locale}.ts`))[locale];
    const admin = await read(`src/lib/i18n/admin/${locale}.ts`);
    const nav = admin.slice(admin.indexOf("\n  nav: {"), admin.indexOf("\n  },", admin.indexOf("\n  nav: {")));
    for (const group of dict.controlRoom.console.groups) {
      for (const name of [group.name, ...group.items.map((i) => i.name)]) assert.ok(nav.includes(`"${name}"`), `${locale} : « ${name} » n'est pas un menu de la console`);
    }
  }
});

test("la landing ne promet pas un paiement qui n'existe pas au portail", async () => {
  for (const f of ["src/lib/i18n/fr.ts", "src/lib/i18n/en.ts", "src/components/landing/content.ts"]) {
    assert.doesNotMatch(await read(f), /virements? bancaires?|carte ou virement|bank transfers?|card or transfer/i, f);
  }
});

test("un hologramme sorti de l'écran rend son contexte WebGL (Chrome Android en accepte 8)", async () => {
  assert.match(await read("src/components/landing/hologram-engine.ts"), /WEBGL_lose_context"\)\?\.loseContext\(\)/);
  assert.match(await read("src/components/landing/Hologram.tsx"), /near && !entry\.isIntersecting\) return setLife/);
});

test("le film ne sature pas la limite Cloudflare (300 requêtes en 10 s par adresse IP)", async () => {
  const film = await read("src/components/landing/ScrollFilm.tsx");
  assert.ok(Number(film.match(/REQUEST_GAP = (\d+)/)?.[1]) >= 100);
  assert.match(film, /nextAt = Math\.max\(nextAt, performance\.now\(\) \+ 10_000\)/); // un refus met tout en pause
});
