import { scene, C, W, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, light, dark } from "../kit.mjs";

/* ── building helpers (property-tour uses them too) ── */
// draw several things as ONE object of the parent scene, sorted at a point; inside, `layer` gives the order
export const group = (s, at, fn, o = {}) => { const g = scene(s.cam); fn(g); s.add(g.svg(), at, o); };
const poly = (s, q, col, extra = "") => `<polygon points="${q.map((p) => s.P(p).map((v) => v.toFixed(1)).join()).join(" ")}" fill="${col}" ${extra}/>`;
export const patch = (s, q, col, layer = 1, extra) => s.add(poly(s, q, col, extra), q[0], { layer });
const facing = (s, q) => { const [a, b, , d] = q.map(s.P); return (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < -0.5; };
// windows and doors on a wall. map(u, v) gives the point in space; items: { u, v, w, h, col, frame, bars } (u = middle, v = bottom)
export function openings(s, map, items, layer, always) {
  const q = (u, v, w, h) => [[u - w / 2, v], [u + w / 2, v], [u + w / 2, v + h], [u - w / 2, v + h]].map(([a, b]) => map(a, b));
  let out = "";
  items.forEach((i) => {
    if (!always && !facing(s, q(i.u, i.v, i.w, i.h))) return;
    const e = i.edge ?? 0.05;
    out += poly(s, q(i.u, i.v - (i.door ? 0 : e), i.w + e * 2, i.h + e * (i.door ? 1 : 2)), i.frame) + poly(s, q(i.u, i.v, i.w, i.h), i.col);
    for (let k = 1; k < (i.panes || 1); k++) out += poly(s, q(i.u - i.w / 2 + i.w * k / i.panes, i.v, 0.04, i.h), i.frame);
    if (i.door) out += poly(s, q(i.u + i.w * 0.3, i.v + i.h * 0.45, 0.05, 0.07), "#ffe2a0");
  });
  s.add(out, map(0, 0), { layer });
}
export const walls = (b) => ({ front: (u, v) => [b.x0 + u, b.y0, v], back: (u, v) => [b.x1 - u, b.y1, v], right: (u, v) => [b.x1, b.y0 + u, v], left: (u, v) => [b.x0, b.y1 - u, v] });
// the same building with its front wall swung open on the right-hand corner. b: { x0, x1, y0, y1, h, mid, wall, inside:[4 colours], rooms:[down left, down right, up left, up right], front }
export function opened(g, b, angle = 112) {
  const w = b.x1 - b.x0, d = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, T = 0.09, half = b.h / 2, I = b.inside;
  g.box(cx, cy, 0, w, d, 0.06, C.wood, { layer: 1, top: "#dcb582" });
  const cell = (k, z) => { const L = k % 2 === 0, a = L ? b.x0 : b.mid, e = L ? b.mid : b.x1; patch(g, [[a, b.y1 - T, z], [e, b.y1 - T, z], [e, b.y1 - T, z + half], [a, b.y1 - T, z + half]], I[k], 1.1); };
  cell(0, 0); cell(1, 0); cell(2, half); cell(3, half);
  [0, half].forEach((z, k) => patch(g, [[b.x1 - T, b.y1 - T, z], [b.x1 - T, b.y0, z], [b.x1 - T, b.y0, z + half], [b.x1 - T, b.y1 - T, z + half]], dark(I[k * 2 + 1], 0.14), 1.15));
  const room = (k, layer, z) => group(g, [cx, cy, z], (r) => b.rooms[k](r, z + 0.06), { layer });
  const part = (z, layer) => g.box(b.mid, cy + 0.02, z + 0.06, 0.07, d - 0.06, half - 0.06, b.wall, { layer });
  room(1, 2, 0); part(0, 2.1); room(0, 2.2, 0);
  g.box(cx, cy, half - 0.04, w, d, 0.1, C.wood, { layer: 3, top: "#dcb582", side: b.wall });
  // the upper part of the back and right walls again, above the floor
  patch(g, [[b.x0, b.y1 - T, half + 0.06], [b.mid, b.y1 - T, half + 0.06], [b.mid, b.y1 - T, b.h], [b.x0, b.y1 - T, b.h]], I[2], 3.1);
  patch(g, [[b.mid, b.y1 - T, half + 0.06], [b.x1, b.y1 - T, half + 0.06], [b.x1, b.y1 - T, b.h], [b.mid, b.y1 - T, b.h]], I[3], 3.1);
  patch(g, [[b.x1 - T, b.y1 - T, half + 0.06], [b.x1 - T, b.y0, half + 0.06], [b.x1 - T, b.y0, b.h], [b.x1 - T, b.y1 - T, b.h]], dark(I[3], 0.14), 3.15);
  room(3, 4, half); part(half, 4.1); room(2, 4.2, half);
  g.box(b.x1 - T / 2, b.y0 + 0.02, 0, T, 0.04, b.h, b.wall, { layer: 4.3 });
  g.box(b.x0 + T / 2, cy, 0, T, d, b.h, b.wall, { layer: 5 });
  // the front wall itself, with the same door and windows
  const a = angle * Math.PI / 180, ux = -Math.cos(a), uy = -Math.sin(a), at = (k, t = 0) => [b.x1 + ux * k - uy * t, b.y0 + uy * k + ux * t];
  g.add(poly(g, [at(0, 0), at(w, 0), at(w, 0.5), at(0, 0.5)].map((p) => [...p, 0]), "#3a2c18", 'opacity=".15" filter="url(#soft)"'), [0, 0, 0], { layer: 6.9 });
  g.prism([at(0), at(w), at(w, T), at(0, T)], 0, b.h, b.wall, { layer: 7 });
  const m0 = at(w / 2), m1 = at(w / 2, T), near = g.P([...m0, 0])[1] > g.P([...m1, 0])[1] ? 0 : T; // the side the reader sees
  openings(g, (u, v) => [...at(w - u, near), v], b.front, 7.1, true);
}
/* ── furniture, x,y = middle, standing on z ── */
export const F = {
  sofa: (g, x, y, z, c = C.teal, w = 1) => { g.box(x, y, z, w, 0.4, 0.2, c); g.box(x, y + 0.2, z, w, 0.1, 0.44, dark(c, 0.1)); [-1, 1].forEach((k) => g.box(x + k * w * 0.5, y, z, 0.1, 0.46, 0.3, dark(c, 0.06))); },
  table: (g, x, y, z, w = 0.6, h = 0.24, c = C.wood) => { [-1, 1].forEach((k) => g.box(x + k * w * 0.4, y, z, 0.06, 0.24, h, dark(c, 0.2))); g.box(x, y, z + h, w, 0.38, 0.05, c, { bias: -0.1 }); },
  bed: (g, x, y, z, c = C.coral) => { g.box(x, y + 0.5, z, 0.84, 0.08, 0.55, C.wood); g.box(x, y, z, 0.8, 0.95, 0.2, C.white); g.box(x, y - 0.14, z + 0.2, 0.82, 0.68, 0.07, c, { bias: -0.1 }); g.box(x, y + 0.33, z + 0.2, 0.56, 0.2, 0.1, C.white, { bias: -0.08 }); },
  counter: (g, x, y, z, w, c = C.teal) => { g.box(x, y, z, w, 0.36, 0.42, c); g.box(x, y, z + 0.42, w + 0.04, 0.4, 0.05, C.white, { bias: -0.05 }); const n = Math.round(w / 0.35); for (let i = 0; i < n; i++) patch(g, [[-0.13, 0.06], [0.13, 0.06], [0.13, 0.36], [-0.13, 0.36]].map(([a, b]) => [x - w / 2 + (i + 0.5) * w / n + a, y - 0.185, z + b]), light(c, 0.18), 1.5); },
  shelf: (g, x, y, z, h = 0.8) => { g.box(x, y, z, 0.5, 0.2, h, C.wood); [C.red, C.teal, C.ochre].forEach((c, i) => patch(g, [[-0.19, 0.05], [0.19 - i * 0.06, 0.05], [0.19 - i * 0.06, 0.2], [-0.19, 0.2]].map(([a, b]) => [x + a, y - 0.105, z + b * 1 + i * h * 0.31]), c, 1.5)); },
  lamp: (g, x, y, z) => { g.cyl(x, y, z, 0.03, 0.6, C.ink, { n: 8 }); g.cone(x, y, z + 0.56, 0.17, 0.24, "#ffd98a", { bias: -0.05 }); },
  bath: (g, x, y, z) => { g.box(x, y, z, 1, 0.46, 0.34, C.white, { top: C.white }); patch(g, [[-0.42, -0.16], [0.42, -0.16], [0.42, 0.16], [-0.42, 0.16]].map(([a, b]) => [x + a, y + b, z + 0.345]), C.water, 1.5); },
  stairs: (g, x, y, z, w, h, n = 7, c = C.wood) => { for (let i = 0; i < n; i++) g.box(x + (i + 0.5) * w / n, y, z, w / n, 0.44, h * (i + 1) / n, c, { top: light(c, 0.35), layer: 1 + i * 0.01 }); },
  frame: (g, x, y, z, w, h, c) => { patch(g, [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y, z + h], [x - w / 2, y, z + h]], C.ink, 0.5); patch(g, [[x - w / 2 + 0.04, y, z + 0.04], [x + w / 2 - 0.04, y, z + 0.04], [x + w / 2 - 0.04, y, z + h - 0.04], [x - w / 2 + 0.04, y, z + h - 0.04]], c, 0.6); },
};
// open ground up to a level horizon, whatever way the camera looks (2D pictures)
export const ground = (s, col) => { const a = (s.cam.yaw || 0) * Math.PI / 180, c = Math.cos(a), k = Math.sin(a); s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]].map(([u, v]) => [u * c + v * k, v * c - u * k]), col); };
// dashes in space that go behind and in front of things
export function route(s, fn, n = 60, o = {}) { for (let i = 0; i < n; i++) { const a = fn(i / n), b = fn((i + 0.55) / n); s.line([a, b], o.color || C.red, { solid: true, straight: true, w: o.w || 6, layer: o.layer ?? 1, bias: -0.05 }); } }

/* ── the one scene: a white house with a timber stair tower and a roof terrace, on a street ── */
const B = { x0: -1.3, x1: 2.6, y0: -1.3, y1: 1.4, h: 2.5, mid: 0.35, wall: "#fffaf0" };
const T = { x0: -2.4, x1: -1.3, y0: -1.55, y1: 0.35, h: 3.5 };
const TIMBER = "#c08a56", TRIM = C.navy;
function house(g, o) {
  const glass = o.night ? "#ffd56b" : C.sky, win = (u, v, w, h, panes) => ({ u, v, w, h, panes, col: glass, frame: TRIM });
  const front = [{ u: 0.62, v: 0, w: 0.58, h: 1.0, col: C.red, frame: TRIM, door: true }, win(2.55, 0.18, 1.7, 0.85, 3), win(0.72, 1.5, 0.8, 0.65, 2), win(2.75, 1.5, 1.2, 0.65, 2)];
  const main = () => {
    if (o.open) opened(g, { ...B, front, inside: ["#f3dcae", "#bfdcd5", "#f0c9b6", "#f3e3bd"], rooms: [
      (r, z) => { F.stairs(r, -1.05, 1.0, z, 1.25, 1.1); r.person(-0.45, -0.85, C.coral, { z, s: 0.85 }); },
      (r, z) => { F.sofa(r, 1.35, 0.85, z, C.teal, 1.2); F.table(r, 1.35, -0.05, z, 0.8, 0.2); F.lamp(r, 2.25, 0.95, z); F.frame(r, 1.35, 1.3, z + 0.62, 0.66, 0.4, C.ochre); },
      (r, z) => { F.bed(r, -0.36, 0.65, z, C.coral); F.lamp(r, 0.2, 1.1, z); },
      (r, z) => { F.table(r, 1.2, 0.7, z, 0.95, 0.36); r.box(1.2, 0.78, z + 0.41, 0.36, 0.05, 0.26, C.ink, { bias: -0.2 }); r.box(1.2, 0.15, z, 0.26, 0.26, 0.24, C.red); F.shelf(r, 2.15, 1.18, z, 0.85); },
    ] });
    else { g.box((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, 0, B.x1 - B.x0, B.y1 - B.y0, B.h, B.wall, { layer: 5 }); const m = walls(B); openings(g, m.front, front, 5.1); openings(g, m.right, [win(0.8, 0.25, 0.8, 0.8, 2), win(1.9, 0.25, 0.7, 0.8), win(1.35, 1.5, 1.3, 0.65, 3)], 5.1); openings(g, m.left, [win(0.55, 1.5, 0.5, 0.65)], 5.1); openings(g, m.back, [win(1.1, 0.1, 1.6, 0.95, 3), win(3, 1.5, 1.1, 0.65, 2)], 5.1); }
    // roof slab, timber terrace, glass railing, planters, two chairs
    const cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, w = B.x1 - B.x0, d = B.y1 - B.y0, z = B.h + 0.1;
    g.box(cx, cy, B.h, w + 0.12, d + 0.12, 0.1, TRIM, { layer: 6 }); g.flat([[B.x0 + 0.1, B.y0 + 0.1], [B.x1 - 0.1, B.y0 + 0.1], [B.x1 - 0.1, B.y1 - 0.1], [B.x0 + 0.1, B.y1 - 0.1]], "#e3bd8b", { z, layer: 6.1 });
    for (let i = 1; i < 9; i++) { const y = B.y0 + i * d / 9; g.line([[B.x0 + 0.1, y, z], [B.x1 - 0.1, y, z]], "#cfa36c", { solid: true, straight: true, w: 1.6, layer: 6.2 }); }
    group(g, [cx, cy, z], (r) => {
      const X0 = B.x0 + 0.05, X1 = B.x1 - 0.05, Y0 = B.y0 + 0.05, Y1 = B.y1 - 0.05, rail = (a, b, n) => { for (let i = 0; i < n; i++) { const p = [0, 1].map((k) => [a[0] + (b[0] - a[0]) * (i + k) / n, a[1] + (b[1] - a[1]) * (i + k) / n]), mid = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, z + 0.2]; r.add(poly(r, [[...p[0], z], [...p[1], z], [...p[1], z + 0.42], [...p[0], z + 0.42]], C.sky, `opacity=".5"`), mid); r.line([[...p[0], z + 0.44], [...p[1], z + 0.44]], TRIM, { solid: true, straight: true, w: 4, layer: 1 }); p.forEach((k) => r.box(k[0], k[1], z, 0.05, 0.05, 0.44, TRIM)); } };
      rail([X0, Y1], [X1, Y1], 4); rail([X1, Y0], [X1, Y1], 3); rail([X0, Y0], [X1, Y0], 4); rail([X0, 0.4], [X0, Y1], 1);
      r.box(2.15, 0.85, z, 0.4, 0.6, 0.2, C.teal); r.ball(2.15, 0.85, z + 0.4, 0.28, C.green, { bias: -0.1 });
      r.box(0.3, 0.98, z, 1.1, 0.34, 0.2, C.teal); [0, 0.36, -0.36].forEach((k) => r.ball(0.3 + k, 0.98, z + 0.34, 0.22, C.green, { bias: -0.1 }));
      if (!o.clearRoof) { F.table(r, 0.95, -0.1, z, 0.5, 0.2); [0.4, 1.5].forEach((x) => r.box(x, -0.1, z, 0.26, 0.3, 0.2, C.ochre)); }
    }, { layer: 6.5 });
  };
  const tower = (k) => {
    const cx = (T.x0 + T.x1) / 2, cy = (T.y0 + T.y1) / 2, w = T.x1 - T.x0, d = T.y1 - T.y0, m = walls(T);
    g.box(cx, cy, 0, w, d, T.h, TIMBER, { layer: k }); 
    Object.entries(m).forEach(([side, f]) => { const n = side === "front" || side === "back" ? w : d, pl = []; for (let u = 0.18; u < n - 0.05; u += 0.19) pl.push({ u, v: 0, w: 0.018, h: T.h, col: dark(TIMBER, side === "left" ? 0.42 : 0.24), frame: "none", edge: 0 }); openings(g, f, pl, k + 0.1); });
    g.box(cx, cy, T.h, w + 0.1, d + 0.1, 0.1, TRIM, { layer: k + 0.2 });
    openings(g, m.front, [win(0.55, 0.45, 0.34, 1.0), win(0.55, 1.95, 0.34, 1.0)], k + 0.3); openings(g, m.left, [win(0.95, 1.95, 0.34, 1.0)], k + 0.3);
  };
  if (Math.sin((g.cam.yaw || 0) * Math.PI / 180) >= 0) { main(); tower(o.open ? 6.6 : 8); } else { tower(2); main(); }
}
function street(cam, o = {}) {
  const s = scene(cam), far = o.board === false, X = far ? Math.min(40, 5 / Math.abs(Math.sin((cam.yaw || 0) * Math.PI / 180) || 0.01)) : 5.5;
  if (!far) s.board(11, 9, "#dfe3bd"); else ground(s, o.night ? "#5d7a68" : "#cfd9a8");
  s.flat([[-X, -4.3], [X, -4.3], [X, -3.1], [-X, -3.1]], o.night ? "#46535a" : "#a9a498"); for (let x = far ? -12.1 : -5.1; x < (far ? 12 : 5); x += 1.3) s.flat([[x, -3.75], [x + 0.65, -3.75], [x + 0.65, -3.65], [x, -3.65]], C.cream, { layer: 0.21 });
  s.flat([[-X, -3.1], [X, -3.1], [X, -2.55], [-X, -2.55]], o.night ? "#8a8c86" : "#f3dfba"); s.flat([[-1.05, -2.6], [-0.3, -2.6], [-0.3, -1.2], [-1.05, -1.2]], o.night ? "#8a8c86" : "#f3dfba");
  if (far) [[-7.4, 3.4, 0.9], [7.6, 3.6, 0.9]].forEach(([x, y, k]) => s.house(x, y, { w: 2.2 * k, d: 1.6, wall: o.night ? "#8d9a99" : C.stone, roof: o.night ? "#4a5d66" : "#a8a294", doorColor: "#8a8378", lit: o.night }));
  s.shade(0.1, 0, 3.1, 2.1);
  group(s, [0.1, 0, 0.8], (g) => house(g, o));
  if (o.only) return s;
  const dim = o.night ? "#24483f" : C.pine;
  [[-4.8, 2.6, 1.15], [-4.7, 0.2, 0.95], [4.8, 3.1, 1.15], [4.9, 0.7, 0.95], [-2.9, 3.9, 0.95]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 2 ? (o.night ? "#33604c" : C.green) : dim));
  if (!o.open) [[0.35, -1.95, 0.55], [1.3, -1.95, 0.5], [2.2, -1.95, 0.55]].forEach(([x, y, k]) => s.bush(x, y, k, o.night ? "#33604c" : C.green));
  s.lamp(-3.3, -2.8); 
  if (o.visitor) s.person(o.visitor[0], o.visitor[1], C.coral, { s: 0.95 });
  return s;
}
const spiral = (t) => { const a = (-100 + 365 * Math.min(t / 0.86, 1)) * Math.PI / 180, k = Math.max(0, (t - 0.86) / 0.14), up = Math.max(0, Math.min(1, (t - 0.42) / 0.44)), x = 0.1 + 3.75 * Math.cos(a), y = 0.1 + 2.75 * Math.sin(a), z = 0.06 + 3.4 * up * up * (3 - 2 * up); return [x + (1 - x) * k, y + (-0.1 - y) * k, z + (2.65 - z) * k * k]; };
const { x: PX, y: PY, w: PW } = PAGE;
const flat = (o = {}) => ({ yaw: 0, pitch: 11, zoom: 84, at: [0.1, 0, 1.55], cx: 544, cy: 280, ...o });
const closing = () => { const y = 178, h = 404; return windowed(PX, y, PW, h, 0, sky(PX, y, PW, h, "#2f4a63", "#e8a88a") + street({ yaw: -26, pitch: 13, zoom: 78, at: [0.2, 0, 1.5], cx: 544, cy: 386 }, { board: false, night: true }).svg()); };
export default {
  "3d": [
    { alt: "A white house with a timber tower and a roof terrace, seen from the street by a film camera", draw: () => { const s = street({ yaw: 24, pitch: 18, zoom: 80, at: [-0.35, -0.5, 1.25] }, { visitor: [-0.7, -2.2] }); s.camera(2.3, -3.6, 0, { flip: true, size: 1.25 }); return picture(s.svg() + scroll(0)); } },
    { alt: "A dashed red line circles the same house and climbs to the camera on its roof terrace", draw: () => { const s = street({ yaw: -30, pitch: 36, zoom: 73, at: [0.15, -0.35, 1.05] }, { clearRoof: true }); route(s, spiral, 74); s.camera(1, -0.1, 2.6, { size: 1.15 }); return picture(s.svg() + scroll(0.5)); } },
    { alt: "The front wall of the same house swings open and shows the stairs, living room, bedroom and study", draw: () => { const s = street({ yaw: 13, pitch: 15, zoom: 104, at: [0.75, -0.6, 1.6] }, { open: true }); return picture(s.svg() + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the white house and a headline", draw: () => picture(page(windowed(PX, PY, PW, 440, 20, sky(PX, PY, PW, 440) + street(flat(), { board: false, visitor: [-0.7, -2.2] }).svg()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with three details marked; the roof terrace is framed in red and shown enlarged", draw: () => {
      const big = [548, 330, 370, 250], K = 2.3, at = [1.6, 0, 2.98], p = scene(flat()).P(at), fw = big[2] / K, fh = big[3] / K, fx = p[0] - fw / 2, fy = p[1] - fh / 2, T3 = scene(flat()).P;
      const pic = sky(PX, PY, PW, 440) + street(flat(), { board: false, visitor: [-0.7, -2.2] }).svg(), a = T3([-1.85, -1.55, 1.95]), b = T3([-0.68, -1.3, 1.35]);
      const zoomed = sky(...big) + street(flat({ zoom: 84 * K, at, cx: big[0] + big[2] / 2, cy: big[1] + big[3] / 2 }), { board: false, only: true }).svg();
      const red = `fill="none" stroke="${C.red}"`;
      return picture(page(windowed(PX, PY, PW, 440, 20, pic + `<path d="M${PX} ${PY}h${PW}v440h-${PW}ZM${fx} ${fy}v${fh}h${fw}v-${fh}Z" fill="#fffdf8" opacity=".5" fill-rule="evenodd"/>`) + bars(184, 616, [300, 280, 200])) + `<path d="M${fx} ${fy + fh}L${big[0]} ${big[1]}M${fx + fw} ${fy + fh}L${big[0] + big[2]} ${big[1]}" ${red} stroke-width="4" stroke-dasharray="10 9"/><rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="8" ${red} stroke-width="6"/>` + `<g filter="url(#card)">${rrect(...big, 14, "#fff")}</g>` + windowed(...big, 14, zoomed) + `<rect x="${big[0]}" y="${big[1]}" width="${big[2]}" height="${big[3]}" rx="14" ${red} stroke-width="7"/>` + dot(a[0], a[1], 1, { color: C.navy }) + dot(b[0], b[1], 2, { color: C.navy }) + dot(fx + fw, fy, 3) + scroll(0.5)); } },
    { alt: "Space for the big numbers above a closing picture of the house at dusk with its windows lit", nums: ["210 m²", "$1.1M"], draw: () => picture(page(closing() + bars(184, 612, [640, 420])) + scroll(1)) },
  ],
};
