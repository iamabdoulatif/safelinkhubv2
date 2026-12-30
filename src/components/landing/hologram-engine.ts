/**
 * Moteur des hologrammes : des arêtes 3D dessinées en WebGL 2, sans bibliothèque.
 *
 * Les fichiers .bin viennent des mêmes modèles Blender que le film du hero
 * (production/sources/hologrammes.py, qui décrit le format). Chaque arête est un
 * rectangle orienté vers l'écran : un trait net au centre, un halo autour.
 * Tout l'effet tient dans les deux shaders : balayage de matérialisation, vue
 * éclatée, impulsions le long des liaisons, socle tournant et poussières.
 */
export type HologramTone = "nuit" | "jour";
export type HologramView = {
  /** Orientation de départ et hauteur du regard, en radians. */
  yaw: number;
  pitch: number;
  /** Tour complet (radians par seconde), ou balancement si 0. */
  spin: number;
  /** Écartement maximal des pièces, de 0 à 1. */
  explode: number;
  /** 1 = le modèle remplit le cadre. */
  zoom: number;
  /** Décalage du modèle dans le cadre, en demi-largeurs et demi-hauteurs. */
  shift?: readonly [number, number];
};

const STRIDE = 16;
const MAX_PIECES = 24;
const FOV = 0.55;

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec3 a;
layout(location=2) in vec3 b;
layout(location=3) in vec4 meta;
uniform vec4 pieces[${MAX_PIECES}];
uniform mat3 rot;
uniform vec4 cam;      // distance, focale / aspect, focale, demi-largeur du trait (px)
uniform vec2 res, shift, span;
uniform float time, explode, scan;
out float side; out float along; out float level; out float depth; flat out int kind;
vec3 place(vec3 p, int k) {
  if (k == 4) { float w = time * (.18 + .1 * meta.x) * (mod(meta.x, 2.) < 1. ? 1. : -1.); p.xz = mat2(cos(w), sin(w), -sin(w), cos(w)) * p.xz; }
  if (k == 5) { p.y += (span.y - span.x + .3) * fract(meta.z / 255. + time * (.03 + .05 * meta.w / 255.)); }
  // Tête de caméra (6) et champ de vision (7) : balayage lent autour du pivot rangé dans la table des pièces.
  if (k > 5) { vec4 q = pieces[int(meta.x)]; float w = sin(time * .55 + q.w) * .5; vec2 d = p.xz - q.xz; p.xz = q.xz + mat2(cos(w), sin(w), -sin(w), cos(w)) * d; }
  if (k < 4) { vec4 q = pieces[int(meta.x)]; p += q.xyz * smoothstep(q.w * .45, q.w * .45 + .7, explode); }
  return p;
}
vec4 project(vec3 p) {
  vec3 v = rot * p; float z = cam.x - v.z;
  return vec4(v.x * cam.y + shift.x * z, v.y * cam.z + shift.y * z, 0., z);
}
void main() {
  kind = int(meta.y);
  vec3 p = place(a, kind), q = place(b, kind);
  vec4 P = project(p), Q = project(q);
  vec2 s0 = P.xy / P.w * res * .5, s1 = Q.xy / Q.w * res * .5, d = s1 - s0;
  float len = max(length(d), .001); d /= len;
  float w = cam.w * (kind == 2 ? 1.5 : 1.);
  vec4 c = corner.x < .5 ? P : Q;
  vec2 s = (corner.x < .5 ? s0 - d * w * .35 : s1 + d * w * .35) + vec2(-d.y, d.x) * corner.y * w;
  // décrochage bref d'une tranche horizontale, comme un projecteur qui accroche
  float slice = floor(s.y / res.y * 34.), beat = floor(time * 9.);
  float hit = step(.985, fract(sin(slice * 12.99 + beat * 78.23) * 43758.5)) * step(.86, fract(sin(beat * 3.1) * 917.));
  s.x += hit * res.x * .012;
  gl_Position = vec4(s / (res * .5) * c.w, 0., c.w);
  vec3 m = corner.x < .5 ? a : b;
  side = corner.y * w; along = mix(meta.z, meta.w, corner.x) / 255.;
  level = kind == 4 || kind == 5 ? -1. : (m.y - span.x) / (span.y - span.x);
  depth = clamp((c.w - cam.x + 1.) * .5, 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in float side; in float along; in float level; in float depth; flat in int kind;
uniform float time, scan, px, force;
uniform vec3 ink, signal;
uniform bool day;
out vec4 color;
float pulse(float x, float speed, float tail) { float p = fract(time * speed - x); return exp(-p * tail) * step(p, .5); }
void main() {
  if (level > scan) discard;
  float d = abs(side), core = 1. - smoothstep(.55 * px, 1.35 * px, d), halo = exp(-d * d / (px * px * 7.));
  float k = kind == 0 ? .62 : kind == 1 ? .17 : kind == 2 ? .20 : kind == 3 ? .10 : kind == 4 ? .34 : kind == 6 ? .55 : kind == 7 ? .10 : .5;
  vec3 c = ink; float hot = 0.;
  if (kind == 2) { hot = pulse(along, .32, 9.) * 2.4; c = signal; }
  if (kind == 3) { hot = pulse(along * .8, .45, 7.) * 1.1; c = signal; }
  if (kind == 7) { hot = pulse(along * .9, .5, 6.) * .8; c = signal; }
  float front = exp(-pow((scan - level) * 9., 2.)) * step(scan, 1.25) * step(0., level);
  float sweep = exp(-pow((level - fract(time * .11) * 1.7 + .3) * 7., 2.)) * step(0., level);
  float line = .84 + .16 * sin(gl_FragCoord.y * 1.9 / px + time * 5.);
  float breathe = .95 + .05 * sin(time * 2.1) * sin(time * 13.);
  float i = (k + hot + front * 1.8 + sweep * .55 * k) * line * breathe * mix(1.15, .34, depth) * force;
  if (day) { float o = clamp((core + halo * .16) * i, 0., 1.); color = vec4(c * o, o); }
  else { vec3 light = mix(c, vec3(1.), clamp(core * (front * .8 + hot * .3), 0., .75)); vec3 o = light * (core * i + halo * i * .20); color = vec4(o, max(o.r, max(o.g, o.b)) * .6); }
}`;

type Model = { n: number; bas: number; haut: number; pieces: number[][]; data: Uint8Array };

async function load(url: string, signal: AbortSignal): Promise<Model> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buffer = await res.arrayBuffer();
  const size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  return { ...head, data: new Uint8Array(buffer, 4 + size) };
}

/** Socle (genre 4) et poussières (genre 5), au même format que les arêtes du modèle. */
function stage(bas: number): Uint8Array {
  const rows: number[][] = [];
  const rings: [number, number, number][] = [[1.02, 96, 1], [0.94, 60, 0.5], [0.72, 48, 0.62]];
  rings.forEach(([radius, count, fill], ring) => {
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2;
      const a1 = a0 + ((Math.PI * 2) / count) * fill;
      const y = bas - 0.05 - ring * 0.012;
      rows.push([Math.cos(a0) * radius * 0.96, y, Math.sin(a0) * radius * 0.96, Math.cos(a1) * radius * 0.96, y, Math.sin(a1) * radius * 0.96, ring, 4, 0, 0]);
    }
  });
  for (let i = 0; i < 70; i++) {
    const a = i * 2.39996;
    const r = 0.92 * Math.sqrt((i + 0.5) / 70);
    const h = 0.012 + 0.03 * ((i * 7) % 5) * 0.25;
    rows.push([Math.cos(a) * r, bas - 0.1, Math.sin(a) * r, Math.cos(a) * r, bas - 0.1 + h, Math.sin(a) * r, 0, 5, (i * 97) % 255, (i * 53) % 255]);
  }
  const out = new DataView(new ArrayBuffer(rows.length * STRIDE));
  rows.forEach((row, i) => {
    for (let j = 0; j < 6; j++) out.setInt16(i * STRIDE + j * 2, Math.round(Math.max(-1, Math.min(1, row[j])) * 32767), true);
    for (let j = 0; j < 4; j++) out.setUint8(i * STRIDE + 12 + j, row[6 + j]);
  });
  return new Uint8Array(out.buffer);
}

const COLORS = {
  // Citron et vert forêt : les jetons du site (DESIGN.md), en valeurs 0 à 1.
  nuit: { ink: [0.72, 0.86, 0.42], signal: [0.835, 0.957, 0.231] },
  jour: { ink: [0.055, 0.431, 0.235], signal: [0.063, 0.184, 0.125] },
} as const;

/**
 * Anime un hologramme dans `canvas` jusqu'à l'appel de la fonction renvoyée.
 * Rien ne tourne hors écran. `still` : une seule image, sans mouvement.
 */
export function startHologram(canvas: HTMLCanvasElement, url: string, tone: HologramTone, view: HologramView, still: boolean, interactive: boolean): () => void {
  const abort = new AbortController();
  const { signal } = abort;
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl) return () => {};

  let model: Model | undefined;
  let count = 0;
  let raf = 0;
  let visible = false;
  let start = 0;
  let last = 0;
  let slow = 0; // images d'affilée trop lentes
  let quality = 1; // baisse sur un téléphone modeste : moins de pixels, même dessin
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, yaw: 0, speed: 0 };
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const u: Record<string, WebGLUniformLocation | null> = {};

  const setup = (m: Model) => {
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "shader");
    gl.useProgram(program);
    for (const name of ["pieces", "rot", "cam", "res", "shift", "span", "time", "explode", "scan", "px", "force", "ink", "signal", "day"]) u[name] = gl.getUniformLocation(program, name);

    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const base = stage(m.bas);
    const all = new Uint8Array(m.data.length + base.length);
    all.set(m.data);
    all.set(base, m.data.length);
    count = all.length / STRIDE;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    for (const [i, size, type, normalized, offset] of [[1, 3, gl.SHORT, true, 0], [2, 3, gl.SHORT, true, 6], [3, 4, gl.UNSIGNED_BYTE, false, 12]] as const) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, normalized, STRIDE, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    const pieces = new Float32Array(MAX_PIECES * 4);
    m.pieces.slice(0, MAX_PIECES).forEach((p, i) => pieces.set(p, i * 4));
    gl.uniform4fv(u.pieces, pieces);
    gl.uniform2f(u.span, m.bas, m.haut);
    gl.uniform3fv(u.ink, COLORS[tone].ink);
    gl.uniform3fv(u.signal, COLORS[tone].signal);
    gl.uniform1i(u.day, tone === "jour" ? 1 : 0);
    gl.enable(gl.BLEND);
    if (tone === "jour") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // « Écran » plutôt qu'addition : là où les traits se serrent, la teinte tient au lieu de virer au blanc.
    else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    model = m;
  };

  const draw = (now: number) => {
    raf = 0;
    if (!model || gl.isContextLost()) return;
    if (!still) schedule();
    // Au doigt, 30 images par seconde suffisent à un décor et ménagent la batterie.
    if (coarse && !still && now - last < 30) return;
    const gap = now - last;
    const dt = Math.min(0.1, gap / 1000);
    last = now;
    slow = gap > 45 && gap < 500 ? slow + 1 : 0; // au-delà : retour d'arrière-plan
    if (slow > 12 && quality > 0.6) {
      quality -= 0.2;
      slow = 0;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2) * quality;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const rect = canvas.getBoundingClientRect();
    const off = (rect.top + rect.height / 2 - window.innerHeight / 2) / window.innerHeight; // 0 = au milieu de l'écran
    if (!start) start = now;
    const t = still ? 2.2 : (now - start) / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    pointer.yaw += pointer.speed * dt;
    pointer.speed *= 0.95;
    // Téléphone tenu droit : le modèle tient entier dans la largeur, vu d'un peu plus haut pour
    // occuper la hauteur ; sans souris, c'est le défilement qui le tourne et l'ouvre.
    const portrait = canvas.clientWidth < 640 && h > w;
    const zoom = portrait ? Math.min(view.zoom, 1.1) : view.zoom;
    const turn = view.spin ? t * view.spin : Math.sin(t * 0.22) * 0.16;
    const yaw = view.yaw + (still ? 0 : turn + off * (coarse ? 1.3 : 0.7)) + pointer.x * 0.22 + pointer.yaw;
    const pitch = view.pitch + (portrait ? 0.12 : 0) + (still ? 0 : off * 0.12) + pointer.y * 0.1;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const f = 1 / Math.tan(FOV / 2);
    const aspect = w / h;
    // Assemblé au milieu de l'écran, il s'ouvre en vue éclatée à l'arrivée et au départ.
    const open = Math.min(1, Math.max(0, (Math.abs(off) - (coarse ? 0.06 : 0.12)) / (coarse ? 0.45 : 0.6)));
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniformMatrix3fv(u.rot, false, [cy, sy * sp, -sy * cp, 0, cp, sp, sy, -cy * sp, cy * cp]);
    gl.uniform4f(u.cam, (f / Math.min(1, aspect) / zoom) * 1.08, f / aspect, f, 6 * dpr);
    gl.uniform2f(u.res, w, h);
    gl.uniform2f(u.shift, view.shift?.[0] ?? 0, view.shift?.[1] ?? 0);
    gl.uniform1f(u.time, t);
    gl.uniform1f(u.explode, still ? view.explode * 0.6 : view.explode * open * open * (3 - 2 * open));
    gl.uniform1f(u.scan, still ? 2 : (t / 2.4) * 1.3);
    gl.uniform1f(u.px, dpr);
    gl.uniform1f(u.force, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };
  const schedule = () => {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(draw);
  };

  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  });
  seen.observe(canvas);
  document.addEventListener("visibilitychange", schedule, { signal });
  // Contexte repris par le navigateur : rien plutôt qu'un rectangle gris.
  canvas.addEventListener("webglcontextlost", () => { canvas.style.visibility = "hidden"; }, { signal });
  if (still) window.addEventListener("resize", schedule, { signal });
  if (!still && !coarse) {
    window.addEventListener("pointermove", (e) => {
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    }, { signal, passive: true });
  }
  if (interactive && !still) {
    let from: number | undefined;
    canvas.addEventListener("pointerdown", (e) => { from = e.clientX; canvas.setPointerCapture(e.pointerId); }, { signal });
    canvas.addEventListener("pointermove", (e) => {
      if (from === undefined) return;
      const turn = ((e.clientX - from) / canvas.clientWidth) * 3.2;
      pointer.yaw += turn;
      pointer.speed = turn * 14;
      from = e.clientX;
    }, { signal });
    for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => { from = undefined; }, { signal });
  }

  load(url, signal)
    .then((m) => {
      setup(m);
      schedule();
    })
    .catch((error) => {
      // Décor : sans lui, la page reste entière.
      if (!signal.aborted) console.warn("Hologramme indisponible", error);
    });

  return () => {
    abort.abort();
    seen.disconnect();
    if (raf) cancelAnimationFrame(raf);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
