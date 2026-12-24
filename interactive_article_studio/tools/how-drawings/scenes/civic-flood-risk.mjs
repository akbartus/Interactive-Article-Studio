import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dark, light } from "../kit.mjs";
// Three levels of ground: the low town (0), the middle bank (MID) and the hill with the shelter (TOP).
// The town never changes. Only the water level (o.water, in units above the low streets) and the route do.
const MID = 0.62, TOP = 1.24, HIGH = 0.44, WATER = "#4f9db0", ROAD = "#f3e3c0";
const EDGE1 = [[-5.5, 0.75], [-4.2, 0.85], [-2.8, 0.6], [-1.2, 0.75], [0.4, 0.55], [2, 0.75], [3.6, 0.95], [5.5, 0.8]];
const EDGE2 = [[-1.5, 4.5], [-1.35, 3.6], [-0.9, 2.85], [0.2, 2.45], [1.8, 2.3], [3.6, 2.4], [5.5, 2.2]];
const BANK = [[-5.5, -2.35], [-3.6, -2.5], [-1.6, -2.25], [0.5, -2.4], [2.6, -2.6], [4.2, -2.45], [5.5, -2.55]];
// the way out: from the house by the river, along the low street, up the two ramps to the shelter door
const WAY = [[-3.55, -1.35, 0], [-2.6, -1.15, 0], [-1.6, -0.95, 0], [-1.15, -0.3, 0], [-1.05, 0.25, 0.04], [-0.95, 1.05, MID], [-0.3, 1.6, MID], [0.75, 1.72, MID], [1.5, 1.95, MID + 0.04], [1.95, 2.65, TOP], [2.5, 2.85, TOP]];
const STOPS = [[-3.55, -1.35, 0], [-0.95, 1.05, MID], [2.5, 2.85, TOP]];
const px = (p) => p.map((q) => q.map((v) => +v.toFixed(1)).join(",")).join(" ");
const hull = (p) => { p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (q) => { const o = []; for (const c of q) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (c[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (c[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(c); } o.pop(); return o; }; return [...half(p), ...half([...p].reverse())]; };
let clip = 0;
function town(cam, o = {}) {
  const s = scene(cam), wide = o.board === false, X = wide ? 40 : 5.5, h = o.water || 0;
  const far = (e) => wide ? [[-X, e[0][1]], ...e, [X, e.at(-1)[1]]] : e, dry = []; // dry: outlines of what stands above the water
  const above = (foot, tops) => dry.push([...foot.map(([x, y]) => [x, y, h]), ...tops]);
  const rise = (x, y, r, top) => { if (top > h) above(s.ring(x, y, r, 12), s.ring(x, y, r, 12).map((p) => [...p, top])); };
  // ground
  if (wide) s.flat([[-X, -30], [X, -30], [X, 4.5], [-X, 4.5]], "#dfe0b2"); else s.board(11, 9, "#dfe0b2");
  const road = (p, w, z, layer) => s.band(p, w, ROAD, { z, layer });
  s.flat([...far(BANK), [X, wide ? -30 : -4.5], [-X, wide ? -30 : -4.5]], C.water);
  [[-4.4, -3.3], [-1.9, -3.75], [0.4, -3.2], [4.3, -3.5]].forEach(([x, y]) => s.line([[x, y, 0], [x + 0.35, y + 0.07, 0], [x + 0.7, y, 0]], "#a9d5da", { solid: true, w: 4 * s.scale / 62, layer: 0.3 }));
  road([[-X, -0.95], [-3, -1.05], [-1, -0.9], [2, -1], [X, -0.95]], 0.5, 0, 0.21); road([[2.95, -2.6], [3, -1.7], [3, -1]], 0.5, 0, 0.21); road([[-1.15, -0.9], [-1.1, 0.35]], 0.5, 0, 0.21);
  const step = (edge, z0, z1, top, layer) => { const f = [...edge, [edge.at(-1)[0], 4.5], ...(edge[0][1] < 4.4 ? [[edge[0][0], 4.5]] : [])], n = f.length; // a sheet of high ground with a cut edge
    for (let i = 0; i < n; i++) { const a = f[i], b = f[(i + 1) % n]; s.wall([[...a, z0], [...b, z0], [...b, z1], [...a, z1]], i % 2 ? dark(top, 0.2) : dark(top, 0.24), { layer }); }
    const wall = f.map((a, i) => { const b = f[(i + 1) % n], q = [[...a, z0], [...b, z0], [...b, z1], [...a, z1]], v = q.map(s.P), ar = v.reduce((t, p, j) => { const m = v[(j + 1) % 4]; return t + p[0] * m[1] - m[0] * p[1]; }, 0); return ar < -0.5 ? `<polygon points="${px(v)}" fill="${dark(top, i % 2 ? 0.22 : 0.27)}"/>` : ""; }).join("");
    s.add(wall, [0, 0, 0], { layer }); s.flat(f, top, { z: z1, layer: layer + 0.01 }); };
  step(far(EDGE1), 0, MID, "#c3d09a", 0.25); road([[-X, 1.6], [-3, 1.65], [-1, 1.6], [0.8, 1.7], [3, 1.65], [X, 1.6]], 0.5, MID, 0.27);
  step(wide ? [...EDGE2, [X, 2.2]] : EDGE2, MID, TOP, "#a5bd86", 0.28); 
  s.flat([[1, 2.75], [4.6, 2.75], [4.6, 3.05], [1, 3.05]], ROAD, { z: TOP, layer: 0.3 });
  // ramps
  const ramp = (x0, y0, z0, x1, y1, z1, w) => { const top = [[x0 - w, y0, z0], [x0 + w, y0, z0], [x1 + w, y1, z1], [x1 - w, y1, z1]]; for (const k of [1, -1]) { const q = [[x0 + k * w, y0, z0], [x1 + k * w, y1, z0], [x1 + k * w, y1, z1]]; s.add(`<polygon points="${px(q.map(s.P))}" fill="${dark(ROAD, 0.25)}"/>`, [0, 0, 0], { layer: 0.31 }); } s.add(`<polygon points="${px(top.map(s.P))}" fill="${light(ROAD, 0.15)}"/>`, [0, 0, 0], { layer: 0.32 }); };
  ramp(-1.08, 0.0, 0, -0.98, 1.4, MID, 0.25); ramp(1.65, 1.75, MID, 1.9, 2.85, TOP, 0.25);
  { const t = h / MID; above([[-1.33 + 0.1 * t, 1.4 * t], [-0.83 + 0.1 * t, 1.4 * t]], [[-1.23, 1.4, MID], [-0.73, 1.4, MID]]); }
  // houses of the low town, then the middle bank
  const home = (x, y, wall, roof, w = 1.45, z = 0) => { const d = 1.15, H = 1.05, R = 0.65; s.house(x, y, { w, d, h: H, wall, roof, roofH: R, z }); if (z < h) above(s.rect(x, y, w, d), [...s.rect(x, y, w * 1.14, d * 1.16).map((p) => [...p, z + H]), [x - w * 0.57, y, z + H + R], [x + w * 0.57, y, z + H + R], ...s.rect(x + w * 0.27, y + d * 0.12, 0.18, 0.18).map((p) => [...p, z + H + R * 1.2])]); };
  home(-4.3, -0.05, "#f8ecd2", C.teal); home(-2.4, -0.1, "#f3cf86", C.coral); home(0.45, -0.1, "#f8ecd2", C.teal); home(2.15, -0.05, "#a9d0c5", C.pine); home(4.3, 0.0, "#f1b49c", C.navy);
  home(-3.9, -1.75, "#f1b49c", C.pine, 1.3); home(1.15, -1.85, "#f3cf86", C.coral, 1.3);
  home(-4.2, 2.6, "#f3cf86", C.teal, 1.45, MID); home(-2.5, 2.75, "#a9d0c5", C.coral, 1.45, MID);
  // bridge, boat-free river, car and gauge
  bridge(s, 3, above, h); s.car(2.75, -1.0, { color: C.ochre, s: 0.9 }); if (h) above(s.rect(2.69, -1.0, 0.66, 0.47), s.rect(2.69, -1.0, 0.66, 0.47).map((p) => [...p, 0.603]));
  gauge(s, -0.75, -2.0); if (h) above(s.rect(-0.75, -2.0, 0.24, 0.14), s.rect(-0.75, -2.0, 0.26, 0.16).map((p) => [...p, 1.55]));
  const tree = (x, y, k, z = 0, c = C.pine) => { s.tree(x, y, k, c, { z }); if (z < h) { rise(x, y, 0.07 * k, 0.4 * k); dry.push([...s.ring(x, y, 0.52 * k, 14).map((p) => [...p, Math.max(h, 0.3 * k)]), [x, y, 1.05 * k]]); dry.push([...s.ring(x, y, 0.42 * k, 14).map((p) => [...p, 0.72 * k]), [x, y, 1.37 * k]]); dry.push([...s.ring(x, y, 0.3 * k, 14).map((p) => [...p, 1.1 * k]), [x, y, 1.7 * k]]); } };
  tree(-5.1, -1.5, 1); tree(-2.5, -1.85, 0.85, 0, C.green); tree(4.6, -1.65, 1); tree(3.3, 0.2, 0.8, 0, C.green); 
  tree(-5.1, 1.35, 0.8, MID, C.green); tree(-1.5, 2.6, 0.95, MID); tree(4.9, 1.45, 0.75, MID); tree(0, 3.4, 1.15, TOP); tree(0.6, 4.0, 1, TOP, C.green); tree(5.05, 3.3, 1.1, TOP);
  school(s, 2.9, 3.6);
  // water: a clear sheet over the low town; what stands above it is painted again on top
  const body = (more) => { if (more) more(s); return s.svg(); };
  s.draw = (more) => {
    if (!h) return tidy(body(more), o.box);
    const base = tidy(s.svg(), o.box), id = "f" + ++clip, edge = far(EDGE1), front = wide ? -30 : -4.5, area = [...edge, [X, front], [-X, front]];
    const sheet = `<polygon points="${px(area.map((p) => s.P([...p, h])))}" fill="${WATER}" opacity=".66"/>` + `<polyline points="${px(edge.map((p) => s.P([...p, h])))}" fill="none" stroke="#e4f3f2" stroke-width="4" stroke-linejoin="round" opacity=".9"/>`;
    const side = (a, b) => { const v = [[...a, 0], [...b, 0], [...b, h], [...a, h]].map(s.P), ar = v.reduce((t, p, j) => { const m = v[(j + 1) % 4]; return t + p[0] * m[1] - m[0] * p[1]; }, 0); return ar < 0 ? `<polygon points="${px(v)}" fill="${dark(WATER, 0.18)}" opacity=".8"/>` : ""; };
    const sides = wide ? "" : side([-X, -4.5], [X, -4.5]) + side([X, -4.5], [X, edge.at(-1)[1]]) + side([-X, edge[0][1]], [-X, -4.5]);
    const waves = [[-4.9, -2.9], [-1.7, -3.1], [1.6, -3.4], [-1.8, -1.45], [3.6, -1.35], [1.9, -1.1]].map(([x, y]) => `<polyline points="${px([[x, y, h], [x + 0.2, y + 0.08, h], [x + 0.4, y, h], [x + 0.6, y + 0.08, h], [x + 0.8, y, h]].map(s.P))}" fill="none" stroke="#d6eef0" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`).join("");
    const holes = dry.map((p) => `<polygon points="${px(hull(p.map(s.P)))}"/>`).join("") + (() => { const f = [...edge, [X, 9], [-X, 9]]; return `<polygon points="${px([...edge.map((p) => s.P([...p, h])), s.P([X, 30, TOP]), [s.P([X, 30, TOP])[0], -900], [s.P([-X, 30, TOP])[0], -900], s.P([-X, 30, TOP])])}"/>`; })();
    const t = scene(cam); if (more) more(t);
    return `<g id="${id}">${base}</g>${sheet}${waves}<clipPath id="${id}c">${holes}</clipPath><g clip-path="url(#${id}c)"><use href="#${id}"/></g>${sides}` + t.svg();
  };
  return s;
}
function bridge(s, x, above, h) {
  const n = 10, z = (i) => 0.12 + 0.42 * Math.sin(i / n * Math.PI), y = (i) => -4.45 + i * 0.21, w = 0.34;
  for (let i = 0; i < n; i++) { const a = [y(i), z(i)], b = [y(i + 1), z(i + 1)], at = [x, (y(i) + y(i + 1)) / 2, 0.2]; s.mesh([[x - w, a[0], a[1] - 0.14], [x + w, a[0], a[1] - 0.14], [x + w, b[0], b[1] - 0.14], [x - w, b[0], b[1] - 0.14], [x - w, a[0], a[1]], [x + w, a[0], a[1]], [x + w, b[0], b[1]], [x - w, b[0], b[1]]], [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [0, 3, 7, 4]], C.stone, { sortAt: at });
    if (h) { const q = [[x - w, a[0], a[1]], [x + w, a[0], a[1]], [x + w, b[0], b[1]], [x - w, b[0], b[1]]].filter((p) => p[2] >= h - 0.02); if (q.length > 3) above([], q); } }
  [-1, 1].forEach((k) => { const r = (d) => [...Array(n + 1).keys()].map((i) => [x + k * w, y(i), z(i) + d]); s.line(r(0.24), C.wood, { solid: true, w: 6 * s.scale / 62, layer: 1, bias: k < 0 ? 0 : -0.3 });
    for (let i = 0; i <= n; i += 2) s.line([[x + k * w, y(i), z(i)], [x + k * w, y(i), z(i) + 0.24]], C.wood, { straight: true, solid: true, w: 5 * s.scale / 62, layer: 1 });
    if (h) for (let i = 0; i < n; i++) { const up = [0, 1].flatMap((j) => [[x + k * w - 0.03, y(i + j), Math.max(h, z(i + j))], [x + k * w + 0.03, y(i + j), Math.max(h, z(i + j))], [x + k * w - 0.03, y(i + j), Math.max(h, z(i + j) + 0.28)], [x + k * w + 0.03, y(i + j), Math.max(h, z(i + j) + 0.28)]]); above([], up); } });
}
// red and white depth gauge
function gauge(s, x, y) { s.shade(x, y, 0.2, 0.15); for (let i = 0; i < 7; i++) s.box(x, y, i * 0.22, 0.24, 0.14, 0.22, i % 2 ? "#fffdf8" : C.red, { sortAt: [x, y, 0.1 + i * 0.05] }); }
// the shelter: a school on the hill, with a flag
function school(s, x, y) {
  const w = 3, d = 1.1, z = TOP, f = y - d / 2 - 0.01, wall = (a, b, u, v, c, n) => s.wall([[x + a, f, z + u], [x + b, f, z + u], [x + b, f, z + v], [x + a, f, z + v]], c, { sortAt: [x, y, z + 0.1 + n * 0.12] }); s.shade(x, y, w * 0.6, d * 0.8, { z });
  s.box(x, y, z, w, d, 1, "#fff6e2", { sortAt: [x, y, z + 0.1] }); s.gable(x, y, z + 1, w * 1.06, d * 1.14, 0.5, C.red, { end: "#fff6e2", sortAt: [x, y, z + 0.2] });
  [-1.2, -0.72, 0.72, 1.2].forEach((u) => { wall(u - 0.17, u + 0.17, 0.3, 0.76, C.teal, 1); wall(u - 0.13, u + 0.13, 0.34, 0.72, C.sky, 2); });
  const pf = f - 0.16; s.box(x, y - 0.2, z, 0.95, d * 0.96, 1.12, "#fff6e2", { sortAt: [x, y - 0.4, z + 0.3] }); s.gable(x, y - 0.2, z + 1.12, d * 1.02, 1.06, 0.42, C.red, { rot: 90, end: "#fff6e2", sortAt: [x, y - 0.4, z + 0.5] });
  const q = (a, b, u, v, c, n) => s.wall([[x + a, pf - 0.02, z + u], [x + b, pf - 0.02, z + u], [x + b, pf - 0.02, z + v], [x + a, pf - 0.02, z + v]], c, { sortAt: [x, y - 0.6, z + 0.6 + n * 0.12] }); q(-0.24, 0.24, 0, 0.66, C.teal, 0); q(-0.2, -0.02, 0.06, 0.6, C.sky, 1); q(0.02, 0.2, 0.06, 0.6, C.sky, 1);
  s.cyl(x, y - 0.1, z + 1.45, 0.03, 1, C.ink, { n: 8, sortAt: [x, y - 0.6, z + 0.9] }); s.sprite([x, y - 0.1, z + 2.45], `<path d="M0 0h36l-9 11 9 11H0Z" fill="${C.red}"/>`, { bias: -0.8 });
}
// smaller files: leaves out what lies outside the box and joins neighbouring faces of one colour
const tidy = (svg, [x0, y0, x1, y1] = [0, 0, 1088, 688]) => {
  const out = []; let last = null;
  for (const l of svg.replace(/\/>/g, "/>\n").split("\n")) {
    const m = l.match(/^<polygon points="([^"]+)" fill="(#\w+)"(?: stroke="(#\w+|none)" stroke-width="[\d.]+" stroke-linejoin="round" ?)?\/>$/);
    if (!m) { if (l) { out.push(l); last = null; } continue; }
    const q = m[1].split(" ").map((v) => v.split(",").map(Number)), X = q.map((v) => v[0]), Y = q.map((v) => v[1]);
    if (Math.max(...X) < x0 || Math.min(...X) > x1 || Math.max(...Y) < y0 || Math.min(...Y) > y1) continue;
    const area = q.reduce((a, v, i) => { const n = q[(i + 1) % q.length]; return a + v[0] * n[1] - n[0] * v[1]; }, 0); if (Math.abs(area) < 0.6) continue; if (area < 0) q.reverse();
    const k = m[2] + (m[3] && m[3] !== "none" ? "s" : ""), d = "M" + q.map((v) => v.join(" ")).join(" ") + "Z";
    if (last && last.k === k) last.d += d; else { last = { k, d, c: m[2] }; out.push(last); }
  }
  return `<g stroke-width=".8" stroke-linejoin="round">` + out.map((o) => typeof o === "string" ? o : `<path d="${o.d}" fill="${o.c}"${o.k.endsWith("s") ? ` stroke="${o.c}"` : ""}/>`).join("\n") + "</g>";
};
const way = (s, pts = WAY, o = {}) => { const up = pts.map(([x, y, z]) => [x, y, Math.max(z, o.z || 0) + 0.04]); s.line(up, "#fffdf8", { solid: true, w: 12, layer: 2, ...o.under }); s.line(up, o.color || C.red, { w: 7, layer: 2.1 }); };
const three = (cam, water, t, more, top = "") => picture(town(cam, { water }).draw(more) + top + scroll(t));
const win = (y, h, cam, o = {}) => windowed(PAGE.x + (o.inset || 0), y, PAGE.w - 2 * (o.inset || 0), h, 20, sky(PAGE.x, y, PAGE.w, h, o.a, o.b) + town({ yaw: 0, pitch: 15, zoom: 74, at: [0, 0, 1.3], cx: 544, cy: 290, ...cam }, { board: false, water: o.water, box: [PAGE.x, y, PAGE.x + PAGE.w, y + h] }).draw(o.more));
const homeIcon = (x, y, c) => `<path d="M${x - 12} ${y}l12-11 12 11v13h-24Z" fill="${c}"/>`;

export default {
  "3d": [
    { alt: "A small town beside a river, with a school on the hill behind it", draw: () => three({ yaw: 26, pitch: 38, zoom: 59, at: [0, 0, 0.7], cx: 535, cy: 356 }, 0, 0, (s) => s.camera(-4.6, 0.6, 4.6, { size: 1.2 })) },
    { alt: "The same town with the river over its banks: water stands halfway up the doors, next to a red and white depth gauge", draw: () => three({ yaw: 14, pitch: 27, zoom: 77, at: [0, -0.2, 0.9], cx: 536, cy: 368 }, HIGH, 0.5, (s) => {
      const x = -0.35, y = -2.1; s.line([[-1.05, y, HIGH], [x + 0.25, y, HIGH]], C.red, { solid: true, straight: true, w: 6, layer: 2 }); s.sprite([x + 0.12, y, HIGH], `<path d="M0-8v-62M-15-50 0-72l15 22" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/><path d="M0-8v-62M-15-50 0-72l15 22" fill="none" stroke="${C.red}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`, { px: 1, layer: 2.2 }); }, card(48, 520, 280, 3)) },
    { alt: "The same flooded town with a dashed red route from a house by the river up the hill to the shelter", draw: () => three({ yaw: -16, pitch: 36, zoom: 68, at: [0, 0.2, 0.9], cx: 552, cy: 352 }, HIGH, 1, (s) => { way(s, WAY, { z: HIGH }); STOPS.forEach(([x, y, z], i) => s.pin(x, y, Math.max(z, HIGH), i + 1, { size: 1.15 })); }, card(48, 530, 260, 2)) },
  ],
  "2d": [
    { alt: "An article page with a big picture of the town by the river and a headline", draw: () => picture(page(win(PAGE.y, 440, {}) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "A flat map of the same town with the flooded streets in blue; the red route has reached the second stop on the way to the shelter", draw: () => picture(page(win(PAGE.y, 440, { pitch: 90, zoom: 53, at: [0, 0.3, 0], cy: 260 }, { water: HIGH, more: (s) => { way(s, WAY, { color: "#a89a80" }); way(s, WAY.slice(0, 6)); STOPS.slice(0, 2).forEach(([x, y], i) => s.pin(x, y, 0, i + 1)); s.pin(STOPS[2][0], STOPS[2][1], 0, 3, { color: "#a89a80" }); } }) + card(184, 430, 300, 3) + bars(184, 616, [640, 600, 420]) + rrect(520, 512, 300, 22, 8, C.ink) + bars(520, 556, [360, 300])) + scroll(0.5)) },
    { alt: "One hundred small houses, 26 of them red, above a closing picture of the flooded town in the evening", nums: ["26 in 100"], draw: () => picture(page([...Array(100).keys()].map((i) => homeIcon(184 + (i % 25) * 30, 166 + Math.floor(i / 25) * 31, i % 25 < 7 && i < 75 + 5 ? C.red : "#d8cfbd")).join("") + win(300, 330, { at: [0, 0, 1.25], zoom: 63, cy: 512 }, { inset: 36, water: HIGH, a: "#e9a06f", b: "#f8dfb0" }) + bars(184, 650, [560, 380])) + scroll(1)) },
  ],
};
