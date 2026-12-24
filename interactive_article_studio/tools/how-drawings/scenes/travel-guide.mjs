import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, light, dark } from "../kit.mjs";
// the walk: along the pavement from the west end to the windmill, with four stops (café, market, tram stop, mill)
const WALK = [[-5.2, -0.5], [-4.1, -0.15], [-2.6, 0], [-1.2, -0.2], [0.4, -0.3], [1.7, -0.45], [2.8, -0.2], [3.7, 0.35]];
const STOPS = [[-4.1, -0.15], [-1.2, -0.2], [1.7, -0.45], [3.7, 0.35]];
const YELLOW = "#f0b429", COBBLE = "#f1e3c6", STREET = "#cfc6b4", LAWN = "#d5dcae";
const px = (p) => p.map((q) => q.map((v) => +v.toFixed(1)).join(",")).join(" ");
// smaller files: leaves out what lies outside the box and joins neighbouring faces of one colour
const tidy = (svg, [x0, y0, x1, y1] = [0, 0, 1088, 688], small, cards = []) => { // small: a thumbnail, without shadows and tiny parts; cards: boxes that cover the scene
  const out = []; let last = null;
  for (const l of svg.replace(/\/>/g, "/>\n").split("\n")) {
    const m = l.match(/^<polygon points="([^"]+)" fill="(#\w+)"(?: stroke="(#\w+|none)" stroke-width="[\d.]+" stroke-linejoin="round" ?)?\/>$/);
    if (small && /url\(#soft\)|^<poly.*fill="none" stroke="(#b9824f|#2a2622)"|^<circle.*url\(#b/.test(l)) continue;
    if (!m) { if (l) { out.push(l); last = null; } continue; }
    let q = m[1].split(" ").map((v) => v.split(",").map(Number)); const X = q.map((v) => v[0]), Y = q.map((v) => v[1]);
    if (Math.max(...X) < x0 || Math.min(...X) > x1 || Math.max(...Y) < y0 || Math.min(...Y) > y1 || cards.some(([a, b, c, d]) => Math.min(...X) > a && Math.min(...Y) > b && Math.max(...X) < c && Math.max(...Y) < d)) continue;
    const area = q.reduce((a, v, i) => { const n = q[(i + 1) % q.length]; return a + v[0] * n[1] - n[0] * v[1]; }, 0); if (Math.abs(area) < (small ? 60 : 4)) continue; if (area < 0) q.reverse();
    const k = m[2] + (m[3] && m[3] !== "none" ? "s" : ""), d = "M" + q.map((v) => (small ? v.map(Math.round) : v).join(" ")).join(" ") + "Z";
    if (last && last.k === k) last.d += d; else { last = { k, d, c: m[2] }; out.push(last); }
  }
  return `<g stroke-width=".8" stroke-linejoin="round">` + out.map((o) => typeof o === "string" ? o : `<path d="${o.d}" fill="${o.c}"${o.k.endsWith("s") ? ` stroke="${o.c}"` : ""}/>`).join("\n") + "</g>";
};

/* objects only this template has; K(n) sorts the parts of one object: a larger n is painted later */
const keys = (s, x, y) => { const sp = Math.max(0.2, Math.sin((s.cam.pitch ?? 32) * Math.PI / 180)); return (n) => [x, y, 0.1 + 0.03 * n / sp]; };
const poly = (s, p, fill, at, o = {}) => s.add(`<polygon points="${px(p.map(s.P))}" fill="${fill}" stroke="${o.stroke || fill}" stroke-width="${o.w || 0.8}" stroke-linejoin="round"/>`, at, o);
const stroke = (s, p, col, w, at, closed) => s.add(`<poly${closed ? "gon" : "line"} points="${px(p.map(s.P))}" fill="none" stroke="${col}" stroke-width="${(w * s.scale / 62).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`, at);
const face = (s, x0, x1, y, z0, z1, col, at) => s.wall([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], col, { sortAt: at });
const sideR = (s, x, y0, y1, z0, z1, col, at) => s.wall([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], col, { sortAt: at });
const sideL = (s, x, y0, y1, z0, z1, col, at) => s.wall([[x, y1, z0], [x, y0, z0], [x, y0, z1], [x, y1, z1]], col, { sortAt: at });

// narrow old-town house with its gable to the street
function gabled(s, x, w, h, wall, roof, o = {}) {
  const y = 1.95, d = 1.5, f = y - d / 2, K = keys(s, x, y), g = w * 0.62, trim = "#fff6e2";
  s.shade(x, y, w * 0.7, d * 0.72);
  s.box(x, y, 0, w, d, h, wall, { sortAt: K(0) });
  s.gable(x, y, h, d, w * (o.step ? 0.98 : 1.1), g, roof, { rot: 90, end: wall, sortAt: K(1) });
  if (o.step) { // stepped front
    const a = w / 2, p = [[-a, h], [-a, h + g * 0.36], [-a * 0.66, h + g * 0.36], [-a * 0.66, h + g * 0.74], [-a * 0.3, h + g * 0.74], [-a * 0.3, h + g * 1.15]], out = [...p, ...p.map(([u, v]) => [-u, v]).reverse()], n = out.length, t = 0.13;
    s.mesh([...out.map(([u, v]) => [x + u, f, v]), ...out.map(([u, v]) => [x + u, f + t, v])], [...[...Array(n - 1).keys()].map((i) => ({ i: [i, i + 1, n + i + 1, n + i], c: trim })), { i: [...Array(n).keys()] }], wall, { sortAt: K(2) });
  }
  const win = (u, z) => { face(s, x + u - 0.15, x + u + 0.15, f - 0.012, z - 0.21, z + 0.21, trim, K(3)); face(s, x + u - 0.105, x + u + 0.105, f - 0.014, z - 0.165, z + 0.165, o.lit ? "#ffd56b" : "#5b93a0", K(4)); };
  for (let z = 1.25; z < h - 0.1; z += 0.62) [-0.26, 0.26].forEach((u) => win(u * w, z));
  win(0, h + g * 0.3);
  // ground floor: door and shop window
  face(s, x - w * 0.42, x - w * 0.14, f - 0.012, 0, 0.66, dark(roof, 0.15), K(3));
  face(s, x - w * 0.04, x + w * 0.42, f - 0.012, 0.2, 0.68, trim, K(3)); face(s, x + w * 0.0, x + w * 0.38, f - 0.014, 0.25, 0.64, o.lit ? "#ffd56b" : "#5b93a0", K(4));
  if (o.awning) awning(s, x, f, 0.95, w * 0.94, 0.42, 0.24, o.awning, K, 5);
}
// striped cloth from the wall (y) towards the street
function awning(s, x, y, z, w, out, drop, col, K, n) {
  const m = 6; for (let i = 0; i < m; i++) { const a = x - w / 2 + i * w / m, b = a + w / m, c = i % 2 ? "#fffaf0" : col; poly(s, [[a, y, z], [b, y, z], [b, y - out, z - drop], [a, y - out, z - drop]], c, K(n)); poly(s, [[a, y - out, z - drop], [b, y - out, z - drop], [b, y - out, z - drop - 0.09], [a, y - out, z - drop - 0.09]], dark(c, 0.14), K(n + 1)); }
}
function church(s, x, y) {
  const K = keys(s, x, y); s.shade(x, y, 0.75, 0.7);
  s.box(x, y, 0, 0.95, 0.95, 2.75, C.cream, { sortAt: K(0) }); s.box(x, y, 2.75, 1.08, 1.08, 0.12, C.stone, { sortAt: K(1) });
  s.mesh([[x - 0.54, y - 0.54, 2.87], [x + 0.54, y - 0.54, 2.87], [x + 0.54, y + 0.54, 2.87], [x - 0.54, y + 0.54, 2.87], [x, y, 3.95]], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], C.coral, { sortAt: K(2) });
  const ring = (r) => [...Array(20).keys()].map((i) => [x + r * Math.cos(i * Math.PI / 10), y - 0.49, 2.38 + r * Math.sin(i * Math.PI / 10)]);
  poly(s, ring(0.25), C.navy, K(1)); poly(s, ring(0.19), "#fffdf8", K(1)); stroke(s, [[x, y - 0.49, 2.51], [x, y - 0.49, 2.38], [x + 0.09, y - 0.49, 2.38]], C.ink, 2.4, K(1));
}
function windmill(s, x, y) {
  const K = keys(s, x, y), oct = (r, z) => [...Array(8).keys()].map((i) => [x + r * Math.cos((i + 0.5) * Math.PI / 4), y + r * Math.sin((i + 0.5) * Math.PI / 4), z]);
  const taper = (r0, z0, r1, z1, c, n) => s.mesh([...oct(r0, z0), ...oct(r1, z1)], [...[...Array(8).keys()].map((i) => [i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i]), [8, 9, 10, 11, 12, 13, 14, 15]], c, { sortAt: K(n) });
  s.shade(x, y, 1, 0.95);
  taper(0.86, 0, 0.8, 0.85, "#c98d72", 0); taper(1.08, 0.85, 1.08, 0.94, C.stone, 1); taper(0.74, 0.94, 0.5, 2.35, C.wood, 2); taper(0.6, 2.35, 0.24, 2.85, C.teal, 3);
  const fy = y - 0.83; face(s, x - 0.17, x + 0.17, fy, 0, 0.52, C.navy, K(1)); [1.3, 1.85].forEach((z, i) => face(s, x - 0.1, x + 0.1, y - 0.7 + i * 0.09, z - 0.13, z + 0.13, "#fff6e2", K(3)));
  const hy = y - 0.78, hz = 2.42; stroke(s, [[x, y - 0.4, hz], [x, hy, hz]], C.ink, 9, K(4));
  for (let i = 0; i < 4; i++) { const a = (i * 90 + 38) * Math.PI / 180, at = (u, v) => [x + u * Math.cos(a) - v * Math.sin(a), hy, hz + u * Math.sin(a) + v * Math.cos(a)];
    poly(s, [at(0.3, 0), at(1.55, 0), at(1.55, 0.36), at(0.3, 0.36)], "#fffaf0", K(5));
    for (let j = 0; j <= 5; j++) stroke(s, [at(0.3 + j * 0.25, 0), at(0.3 + j * 0.25, 0.36)], C.wood, 2, K(6)); stroke(s, [at(0.3, 0.36), at(1.55, 0.36)], C.wood, 2, K(6)); stroke(s, [at(0.3, 0.18), at(1.55, 0.18)], C.wood, 1.6, K(6));
    stroke(s, [at(0, 0), at(1.6, 0)], dark(C.wood, 0.45), 5, K(7)); }
  stroke(s, [[x, hy, hz], [x + 0.001, hy, hz]], C.ink, 15, K(8));
}
// the yellow tram, along the street
export function tram(s, x, y) {
  const L = 3, D = 0.8, K = keys(s, x, y), a = x - L / 2, b = x + L / 2, f = y - D / 2, glass = "#3f7f8c", cream = "#fff6e2";
  s.shade(x, y, L * 0.55, D * 0.75, { opacity: 0.24 });
  [-0.95, 0.95].forEach((u) => s.box(x + u, y, 0, 0.7, D * 0.8, 0.2, C.ink, { sortAt: K(0) }));
  s.box(x, y, 0.16, L, D, 0.5, YELLOW, { sortAt: K(1) }); s.box(x, y, 0.66, L, D, 0.5, cream, { sortAt: K(2) });
  s.box(x, y, 1.16, L * 0.95, D * 0.72, 0.08, "#6d6a64", { sortAt: K(3) }); s.box(x, y, 1.24, L * 0.5, D * 0.5, 0.1, "#85817a", { sortAt: K(4) });
  for (let i = 0; i < 7; i++) { if (i === 1 || i === 5) continue; const u = a + 0.12 + i * 0.4; face(s, u, u + 0.32, f - 0.01, 0.72, 1.06, glass, K(3)); }
  [1, 5].forEach((i) => { const u = a + 0.12 + i * 0.4; face(s, u, u + 0.32, f - 0.01, 0.2, 1.08, dark(YELLOW, 0.28), K(3)); face(s, u + 0.03, u + 0.145, f - 0.012, 0.42, 1.03, glass, K(4)); face(s, u + 0.175, u + 0.29, f - 0.012, 0.42, 1.03, glass, K(4)); });
  face(s, a, b, f - 0.01, 0.6, 0.65, C.navy, K(2));
  sideR(s, b + 0.01, y - 0.31, y + 0.31, 0.72, 1.08, glass, K(3)); sideL(s, a - 0.01, y - 0.31, y + 0.31, 0.72, 1.08, glass, K(3));
  [-0.24, 0.17].forEach((v) => { sideR(s, b + 0.01, y + v, y + v + 0.1, 0.34, 0.45, "#fffdf8", K(3)); sideL(s, a - 0.01, y + v, y + v + 0.1, 0.34, 0.45, "#fffdf8", K(3)); });
  stroke(s, [[x - 0.35, y, 1.34], [x + 0.1, y, 1.6], [x - 0.25, y, 1.86]], C.ink, 3, K(5)); stroke(s, [[x - 0.25, y - 0.25, 1.86], [x - 0.25, y + 0.25, 1.86]], C.ink, 4, K(5));
}
function bike(s, x, y, col = C.red) {
  const K = keys(s, x, y), at = (u, z) => [x + u, y, z], wheel = (u) => [...Array(18).keys()].map((i) => at(u + 0.2 * Math.cos(i * Math.PI / 9), 0.2 + 0.2 * Math.sin(i * Math.PI / 9)));
  s.shade(x, y, 0.45, 0.1); stroke(s, wheel(-0.27), C.ink, 2.8, K(0), true); stroke(s, wheel(0.27), C.ink, 2.8, K(0), true);
  stroke(s, [at(-0.27, 0.2), at(-0.12, 0.45), at(0.2, 0.47), at(0, 0.2), at(-0.27, 0.2)], col, 3.6, K(1)); stroke(s, [at(0, 0.2), at(-0.14, 0.53)], col, 3.6, K(1)); stroke(s, [at(0.27, 0.2), at(0.18, 0.58), at(0.28, 0.6)], col, 3.6, K(1)); stroke(s, [at(-0.21, 0.54), at(-0.07, 0.54)], C.ink, 5, K(2));
}
function cafe(s, x, y) { // parasol, table, two stools
  const K = keys(s, x, y), n = 8, p = (i) => [x + 0.62 * Math.cos((i + 0.5) * Math.PI / 4), y + 0.62 * Math.sin((i + 0.5) * Math.PI / 4), 1.02];
  s.shade(x, y, 0.6, 0.5); [-0.34, 0.34].forEach((u) => s.cyl(x + u, y - 0.05, 0, 0.09, 0.2, C.wood, { n: 12, sortAt: K(0) })); s.cyl(x, y, 0, 0.035, 1.1, C.ink, { n: 8, sortAt: K(1) }); s.cyl(x, y, 0.32, 0.24, 0.05, "#fffaf0", { n: 18, sortAt: K(1) });
  s.mesh([...[...Array(n).keys()].map(p), [x, y, 1.36]], [...Array(n).keys()].map((i) => ({ i: [i, (i + 1) % n, n], c: i % 2 ? "#fffaf0" : C.red })), C.red, { sortAt: K(3) });
}
function market(s, x, y) { // fruit stall
  const K = keys(s, x, y); s.shade(x, y, 0.75, 0.45);
  [-0.52, 0.52].forEach((u) => s.cyl(x + u, y + 0.22, 0, 0.03, 1.2, C.wood, { n: 8, sortAt: K(0) })); s.box(x, y, 0, 1.15, 0.5, 0.42, C.wood, { sortAt: K(1) });
  [[-0.38, C.red], [0, C.ochre], [0.38, C.green]].forEach(([u, c]) => { for (let i = 0; i < 6; i++) s.ball(x + u + (i % 3 - 1) * 0.11, y + 0.06 - Math.floor(i / 3) * 0.15, 0.47, 0.075, c, { sortAt: K(2), bias: -0.35 }); });
  [-0.52, 0.52].forEach((u) => stroke(s, [[x + u, y - 0.28, 0], [x + u, y - 0.28, 0.98]], C.wood, 3.4, K(14))); awning(s, x, y + 0.26, 1.24, 1.25, 0.62, 0.24, C.teal, K, 15);
}
function stop(s, x, y) { // tram stop: pole with a round sign, bench
  s.bench(x - 0.85, y + 0.35, { s: 0.85 }); const K = keys(s, x, y); s.shade(x, y, 0.14, 0.1); s.cyl(x, y, 0, 0.04, 1.45, C.ink, { n: 8, sortAt: K(0) });
  s.sprite([x, y, 1.5], `<circle r="17" fill="${C.navy}"/><circle r="13" fill="${YELLOW}"/><path d="M-6-6h12v9h-12ZM-4 6h3M1 6h3" fill="${C.navy}" stroke="${C.navy}" stroke-width="2"/>`, { bias: -0.1 });
}
// the one scene: high street with café, market, tram stop and the windmill at the end
function town(cam, o = {}) {
  const s = scene(cam), X = o.board === false ? 40 : 5.5, B = o.board === false ? 9 : 4.5;
  if (o.board === false) s.flat([[-40, -14], [40, -14], [40, B], [-40, B]], o.lawn || "#cfd9a8"); else s.board(11, 9, LAWN);
  const strip = (y0, y1, c) => s.flat([[-X, y0], [X, y0], [X, y1], [-X, y1]], c);
  strip(-1.1, 2.75, COBBLE); strip(-2.75, -1.1, STREET); strip(-1.16, -1.04, "#fffaf0"); strip(-2.81, -2.69, "#fffaf0");
  s.flat(s.ring(3.95, 1.5, 1.42, 40, 1.4), "#e4cb9d"); s.flat(s.ring(3.95, 1.5, 1.2, 40, 1.18), "#f7ecd3");
  [-2.2, -1.65].forEach((y) => s.line([[-X, y, 0], [X, y, 0]], "#8b867c", { solid: true, w: 3.4 * s.scale / 62, layer: 0.3 }));
  s.house(-4.15, 3.65, { w: 1.6, d: 1.1, h: 1.1, wall: "#f6dfb5", roof: C.coral }); church(s, -2.6, 3.6); s.house(0.6, 3.65, { w: 1.7, d: 1.1, h: 1.1, roof: C.coral }); s.tree(2.3, 3.5, 1.3); s.tree(-1.3, 3.6, 1.2, C.green); s.bush(5.0, 3.5, 1.2);
  const lit = o.lit;
  gabled(s, -4.55, 1.2, 1.9, "#e58f74", C.teal, { awning: C.red, lit }); gabled(s, -3.25, 1.25, 2.2, "#f0c56c", dark(C.coral, 0.15), { step: true, lit }); gabled(s, -1.95, 1.2, 1.75, C.mint, C.pine, { lit, awning: C.ochre }); gabled(s, -0.65, 1.25, 2.3, "#f8ecd2", C.coral, { step: true, lit }); gabled(s, 0.65, 1.2, 1.9, "#7fb0b0", C.navy, { lit }); gabled(s, 1.9, 1.15, 1.7, "#eaa58a", C.teal, { lit });
  windmill(s, 3.95, 1.75);
  cafe(s, -4.6, 0.6); cafe(s, -3.3, 0.6); market(s, -1.5, 0.45); stop(s, 2.65, -0.8); s.person(-2.45, 0.55, C.navy); s.person(1.45, 0.45, C.coral);
  tram(s, 0.9, -1.93);
  s.tree(-5.05, -3.75, 0.9); s.tree(4.95, -3.6, 0.95, C.green); s.bush(-3.9, -4.0, 0.6); s.bush(3.6, -3.95, 0.75); bike(s, -2.0, -3.3); bike(s, -1.0, -3.3, C.teal); s.bench(1.6, -3.5); s.lamp(-2.75, -3.0); s.lamp(3.35, -3.0);
  return s;
}
const route = (s, pts = WALK, col = C.red, o = {}) => s.line(pts.map((p) => [...p, 0.04]), col, { layer: 0.6, ...o });
const pins = (s, list, o = {}) => list.forEach((n) => s.pin(...STOPS[n - 1], 0.04, n, { size: 1.05, ...o }));
// the town seen from straight above, as a map
function map(x, y, w, h, zoom, r, done) {
  const s = town({ yaw: 0, pitch: 90, zoom, at: [0, 0.35, 0], cx: x + w / 2, cy: y + h / 2 }, { board: false }), k = zoom / 72;
  if (done < 4) { route(s, WALK, "#fffdf8", { w: 9 * k, solid: true }); route(s, WALK, "#b9aa8e", { w: 6 * k, dash: "3 14" }); }
  route(s, done < 4 ? WALK.slice(0, 6) : WALK, C.red, { w: 9 * k });
  STOPS.slice(0, done).forEach((p, i) => s.pin(...p, 0, i + 1, { size: 1.15 * Math.max(k, 0.5) }));
  return windowed(x, y, w, h, r, tidy(s.svg(), [x, y, x + w, y + h], w < 400));
}
const three = (cam, t, more, cards) => { const s = town(cam), top = more(s) || ""; return picture(tidy(s.svg(), undefined, false, cards) + top + scroll(t)); };
const front = (o = {}) => town({ yaw: 0, pitch: 13, zoom: 75, at: [0, 0, 1.55], cx: 544, cy: 282, ...o.cam }, { board: false, ...o });
// small drawings for cards: tram, bike, clock
const tramIcon = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-46" y="-24" width="92" height="24" rx="6" fill="#fff6e2" stroke="#6d6a64" stroke-width="3"/><rect x="-46" y="-4" width="92" height="22" rx="5" fill="${YELLOW}"/><path d="M-37-17h16v13h-16ZM-13-17H3v13h-16ZM11-17h26v13H11Z" fill="#3f7f8c"/><path d="M-10-26 4-38l-12-9" fill="none" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round"/><circle cx="-24" cy="19" r="8" fill="${C.ink}"/><circle cx="24" cy="19" r="8" fill="${C.ink}"/></g>`;
const bikeIcon = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="-26" cy="6" r="20" stroke="${C.ink}" stroke-width="5"/><circle cx="26" cy="6" r="20" stroke="${C.ink}" stroke-width="5"/><path d="M-26 6-12-20H18L0 6ZM0 6-14-28M26 6 16-32h11" stroke="${C.red}" stroke-width="6"/><path d="M-22-29h15" stroke="${C.ink}" stroke-width="7"/></g>`;
const clockIcon = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><circle r="29" fill="#fffdf8" stroke="${C.teal}" stroke-width="7"/><path d="M0-17V0l12 8" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>`;
const coin = (x, y) => `<circle cx="${x}" cy="${y}" r="15" fill="${C.ochre}"/><circle cx="${x}" cy="${y}" r="10" fill="${light(C.ochre, 0.35)}"/>`;
const plate = (x, y, w, h) => `<g filter="url(#card)">${rrect(x, y, w, h, 14, "#fffdf8")}</g>`;

export default {
  "3d": [
    { alt: "An old town street with a yellow tram, a market and a windmill, seen from high above by a camera that is coming down", draw: () => three({ yaw: 30, pitch: 42, zoom: 57, at: [0, 0, 1], cx: 545, cy: 340 }, 0, (s) => { s.line([[-5.2, -0.5, 5.7], [-5.2, -0.5, 0.15]], "#fffdf8", { straight: true, layer: 2.8, w: 13, solid: true }); s.line([[-5.2, -0.5, 5.7], [-5.2, -0.5, 0.1]], C.red, { straight: true, layer: 2.9, w: 7 }); s.sprite([-5.2, -0.5, 0.05], `<path d="M-15-22 0 0l15-22" fill="none" stroke="${C.red}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`, { px: 1, layer: 2.9 }); s.camera(-5.2, -0.5, 5.7, { size: 1.3 }); }) },
    { alt: "The camera walks along the street on a dashed red line past the café, the market and the tram stop to the windmill", draw: () => three({ yaw: -8, pitch: 33, zoom: 74, at: [0, -0.1, 1.05], cx: 530, cy: 358 }, 0.5, (s) => { route(s, WALK, C.red, { w: 7 }); s.camera(-2.75, 0, 0.04, { size: 1.15 }); pins(s, [1, 2, 3, 4]); }) },
    { alt: "The same street with a small map, a card with tram and bike prices and a card with tips", draw: () => three({ yaw: -24, pitch: 27, zoom: 68, at: [0.5, 0, 0.95], cx: 560, cy: 334 }, 1, (s) => { route(s, WALK, C.red, { w: 7 }); pins(s, [3, 4]);
      return plate(40, 440, 330, 212) + map(52, 452, 306, 188, 27.5, 8, 4) + plate(394, 484, 268, 168) + tramIcon(456, 535, 0.82) + bikeIcon(456, 607, 0.8) + coin(536, 530) + bars(562, 525, [70]) + [0, 1, 2].map((i) => coin(536 + i * 20, 604)).join("") + bars(606, 599, [34]) + plate(686, 484, 290, 168) + clockIcon(738, 536, 0.95) + rrect(786, 512, 130, 13, 6, C.teal) + bars(786, 538, [160, 120]) + bars(712, 586, [234, 214, 150]); }, [[44, 444, 366, 648], [398, 488, 658, 648], [690, 488, 972, 648]]) },
  ],
  "2d": [
    { alt: "An article page with a big picture of the old town street and a headline", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, sky(PAGE.x, PAGE.y, PAGE.w, 440) + tidy(front().svg())) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "A flat map of the same street: the red route has reached the third stop, the rest is still dotted", draw: () => picture(page(map(PAGE.x, PAGE.y, PAGE.w, 440, 63, 20, 3) + card(184, 430, 300, 3) + bars(184, 616, [640, 600, 420]) + rrect(520, 512, 300, 22, 8, C.ink) + bars(520, 556, [360, 300])) + scroll(0.5)) },
    { alt: "Three price and time figures for tram, bike and travel time, above a closing picture of the street and windmill in the evening", nums: ["€2.40", "€15", "12 min"], draw: () => picture(page(tramIcon(262, 206, 0.95) + bikeIcon(530, 202, 0.95) + clockIcon(806, 200, 0.95) + windowed(PAGE.x + 36, 262, PAGE.w - 72, 330, 16, sky(PAGE.x, 262, PAGE.w, 330, "#e9a06f", "#f8dfb0") + `<circle cx="872" cy="318" r="34" fill="#fff3cf"/>` + tidy(front({ cam: { at: [2.95, 0, 1.6], zoom: 82, cx: 544, cy: 414 }, lit: true, lawn: "#c4c795" }).svg(), [170, 262, 918, 592])) + bars(PAGE.x + 36, 622, [560, 380])) + scroll(1)) },
  ],
};
