import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand, num, light, dark } from "../kit.mjs";
const HOT = C.red, WARM = "#e8957c", COLD = "#2e8c99", COOL = "#7cc4cd", IN = "#f7dfae", PY = -1.2;
const X0 = -4.4, X1 = 0.9, Y0 = -1.6, Y1 = 1.8, H = 2.3, T = 0.16, RX = (X0 + X1) / 2, RZ = 4.05;
const HEX = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
// pipe through points [x,y,z], a darker edge and white arrow heads at [from, to] places
function pipe(s, points, color, arrows = []) {
  const w = 0.13 * s.scale; s.line(points, dark(color, 0.3), { solid: 1, straight: 1, w: w + 3, layer: 2 }); s.line(points, color, { solid: 1, straight: 1, w, layer: 2, bias: -0.01 });
  arrows.forEach(([a, b]) => { const p = s.P(a), q = s.P(b), r = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI, k = s.scale / 62; s.add(`<path transform="translate(${p[0].toFixed(1)} ${p[1].toFixed(1)}) rotate(${r.toFixed(0)}) scale(${k.toFixed(2)})" d="M10 0-7-10-3 0-7 10Z" fill="${color}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>`, a, { layer: 2.1 }); });
}
// the outdoor unit: white box with a round fan
function unit(s, x, y) {
  s.shade(x, y, 0.95, 0.5); s.box(x, y, 0, 1.7, 0.95, 0.1, C.stone, { bias: 0.3 });
  [-0.5, 0.5].forEach((a) => s.box(x + a, y, 0.1, 0.16, 0.6, 0.1, C.ink, { bias: 0.2 })); s.box(x, y, 0.2, 1.45, 0.65, 1.2, "#f7f6f1");
  const fy = y - 0.335, cx = x - 0.17, cz = 0.8, disc = (r, col, n = 30) => s.wall([...Array(n).keys()].map((i) => { const a = i / n * 2 * Math.PI; return [cx + r * Math.cos(a), fy, cz + r * Math.sin(a)]; }), col, { sortAt: [x, y - 0.5, 0.9] });
  disc(0.5, C.stone); disc(0.46, C.navy);
  for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * Math.PI + 0.3, p = (r, d) => [cx + r * Math.cos(a + d), fy, cz + r * Math.sin(a + d)]; s.wall([p(0.08, 0), p(0.41, 0.08), p(0.43, 0.45), p(0.36, 0.7), p(0.12, 0.6)], C.mint, { sortAt: [x, y - 0.52, 0.9] }); }
  disc(0.1, "#f7f6f1", 16);
  [0.5, 0.62, 0.74, 0.86].forEach((z) => s.wall([[x + 0.42, fy, z], [x + 0.62, fy, z], [x + 0.62, fy, z + 0.05], [x + 0.42, fy, z + 0.05]], C.grey, { sortAt: [x, y - 0.5, 0.9] }));
}
// The one scene: a house cut open at the front, the heat pump outside and the loop between them.
// It is stacked from four small scenes (back, room, near wall and roof, outside) so nothing sorts wrongly.
function home(cam, o = {}) {
  const a = scene(cam), b = scene(cam), c = scene(cam), d = scene(cam), my = (Y0 + Y1) / 2, dy = Y1 - Y0;
  if (o.board !== false) a.board(11.4, 7.6, "#f3f5f1"); else a.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], "#f0f4f1");
  a.shade(RX, my, 3.3, 2.2, { opacity: 0.2 }); a.flat([[2.2, 0.9], [4.6, 1.2], [5, 2.6], [3.3, 3.1], [1.9, 2.3]], "#e0ebea"); a.flat([[-5.4, -3.2], [-3.2, -3.4], [-2, -2.8], [-3.6, -2.4], [-5.2, -2.5]], "#e0ebea");
  a.tree(2.6, 2.6, 1.35); a.tree(4.4, 2.1, 1.1, C.green);
  if (o.board === false) { a.tree(-5.2, 1.2, 1.2); a.tree(5.6, 0.6, 1.3); }
  // shell
  b.box(RX, my, 0, X1 - X0 + 2 * T, dy + T, 0.12, C.wood, { top: "#dcb27a", layer: 0.1 });
  const pent = [[X0 - T, 0], [X1 + T, 0], [X1 + T, H], [RX, RZ], [X0 - T, H]], n = 5;
  b.mesh([...pent.map(([x, z]) => [x, Y1, z]), ...pent.map(([x, z]) => [x, Y1 + T, z])], [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9], ...[...Array(n).keys()].map((i) => [i, (i + 1) % n, n + (i + 1) % n, n + i])], IN, { layer: 0.2 });
  b.box(X0 - T / 2, my, 0, T, dy, H, IN, { layer: 0.3 });
  b.flat([[-3.9, -0.9], [-1.5, -0.9], [-1.5, 0.5], [-3.9, 0.5]], C.coral, { z: 0.13, layer: 0.32 }); b.flat([[-3.75, -0.75], [-1.65, -0.75], [-1.65, 0.35], [-3.75, 0.35]], "#eeb39c", { z: 0.13, layer: 0.33 });
  // window, picture, radiator, sofa
  const w = (x, z, ww, hh, col, k) => b.wall([[x - ww / 2, Y1 - k, z], [x + ww / 2, Y1 - k, z], [x + ww / 2, Y1 - k, z + hh], [x - ww / 2, Y1 - k, z + hh]], col, { sortAt: [x, Y1 - k * 20, z] });
  w(-1.15, 1.35, 1.2, 1.0, C.white, 0.01); w(-1.44, 1.42, 0.5, 0.86, C.sky, 0.02); w(-0.86, 1.42, 0.5, 0.86, C.sky, 0.02);
  w(-3.25, 1.55, 0.9, 0.7, C.wood, 0.01); w(-3.25, 1.62, 0.76, 0.56, C.mint, 0.02);
  for (let i = 0; i < 7; i++) b.box(-1.66 + i * 0.17, 1.55, 0.25, 0.13, 0.2, 0.8, C.coral, { layer: 1.1 }); b.box(-1.15, 1.6, 0.34, 1.15, 0.1, 0.08, dark(C.coral, 0.2), { layer: 1.05 });
  b.shade(-3.25, 1.1, 0.95, 0.5, { z: 0.13 });
  b.box(-3.25, 1.45, 0.2, 1.7, 0.24, 0.85, C.teal, { layer: 1.2 }); b.box(-3.25, 1.05, 0.2, 1.5, 0.75, 0.36, light(C.teal, 0.12), { layer: 1.21 });
  [-0.84, 0.84].forEach((k) => b.box(-3.25 + k, 1.1, 0.13, 0.2, 0.9, 0.62, C.teal, { layer: 1.22 }));
  const p = scene(cam); p.person(-2.35, -0.2, C.ochre, { s: 1.5, z: 0.12 });
  // hot water to the radiator, then the indoor heat exchanger
  const e = scene(cam), r = 0.22;
  pipe(e, [[-0.3, -0.95, r], [-0.95, -0.95, r], [-0.95, 1.4, r], [-0.95, 1.4, 0.4]], HOT, [[[-0.95, 0.2, r], [-0.95, 0.6, r]]]);
  const g = scene(cam); g.shade(-0.1, -0.95, 0.5, 0.4, { z: 0.13 }); g.box(-0.1, -0.95, 0.12, 0.8, 0.55, 1.85, "#f7f6f1");
  const gy = -0.95 - 0.285, coil = []; for (let i = 0; i < 6; i++) { const z = 1.75 - i * 0.24; coil.push(...(i % 2 ? [[-0.37, gy, z], [0.17, gy, z]] : [[0.17, gy, z], [-0.37, gy, z]])); }
  g.wall([[-0.45, gy, 0.4], [0.25, gy, 0.4], [0.25, gy, 1.88], [-0.45, gy, 1.88]], "#f6d3c3", { sortAt: [-0.1, -1.6, 1] }); g.line(coil, HOT, { solid: 1, straight: 1, w: 0.085 * g.scale, layer: 2 });
  pipe(g, [[0.3, PY, 1.72], [X1 + 0.05, PY, 1.72]], HOT, []); pipe(g, [[0.3, PY, 0.5], [X1 + 0.05, PY, 0.5]], WARM, []);
  if (o.heat !== false) [-1.5, -1.15, -0.8].forEach((x) => g.sprite([x, 1.4, 1.12], `<path d="M0 0c-8-8 8-14 0-24s8-14 0-22" fill="none" stroke="${C.red}" stroke-width="4.5" stroke-linecap="round" opacity=".75"/>`, { layer: 0.5 }));
  // near wall and roof
  c.box(X1 + T / 2, my, 0, T, dy, H, C.cream, { layer: 0.5 });
  const slab = (xa, za, xb, zb) => { const f = Y0 - 0.14, k = Y1 + 0.3, t = 0.18; c.mesh([[xa, f, za], [xb, f, zb], [xb, f, zb + t], [xa, f, za + t], [xa, k, za], [xb, k, zb], [xb, k, zb + t], [xa, k, za + t]], HEX, C.red); };
  const sl = (RZ - H) / (X1 + T - RX), ov = 0.4; slab(X0 - T - ov, H - sl * ov, RX, RZ); slab(X1 + T + ov, H - sl * ov, RX, RZ);
  c.box(X1 - 1.15, 0.9, 3.05, 0.42, 0.42, 1.05, dark(C.cream, 0.2), { layer: cam.yaw < -2 ? 1.2 : 0.4 });
  // outside: valve, compressor, unit and the loop
  unit(d, 3.8, PY); const cx = 2.35;
  d.shade(cx, PY, 0.42, 0.36); d.cyl(cx, PY, 0, 0.36, 0.12, C.ink); d.cyl(cx, PY, 0.12, 0.3, 0.8, C.teal, { bias: -0.05 }); d.cyl(cx, PY, 0.92, 0.22, 0.12, light(C.teal, 0.15), { bias: -0.1 });
  pipe(d, [[cx, PY, 1.04], [cx, PY, 1.72], [X1 + T, PY, 1.72]], HOT, [[[1.75, PY, 1.72], [1.4, PY, 1.72]]]);
  pipe(d, [[3.1, PY, 0.75], [cx + 0.3, PY, 0.75]], COOL, []);
  const lo = scene(cam), ly = PY - 0.42;
  pipe(lo, [[X1 + T, PY, 0.5], [1.55, PY, 0.5]], WARM, []); pipe(lo, [[1.55, PY, 0.5], [1.85, ly, 0.3], [3.0, ly, 0.3], [3.2, PY - 0.33, 0.3]], COLD, [[[2.55, ly, 0.3], [2.8, ly, 0.3]]]);
  const v = scene(cam); v.box(1.55, PY, 0.36, 0.34, 0.3, 0.3, C.ochre); v.cyl(1.55, PY, 0.66, 0.04, 0.16, C.ink, { n: 8, bias: -0.2 }); v.cyl(1.55, PY, 0.82, 0.16, 0.06, C.ink, { n: 16, bias: -0.3 });
  const top = scene(cam); top.done = () => [a, b, e, p, g, c, d, lo, v, top].map((q) => q.svg()).join("\n"); return top;
}
const STAGES = [[3.8, PY, 1.42], [2.35, PY, 1.08], [-0.1, PY, 1.9], [1.55, PY, 0.86]];
const front = (more = {}) => ({ yaw: 0, pitch: 13, zoom: 75, at: [-0.15, 0, 2], cx: 544, cy: 272, ...more });
const WIN = [PAGE.x, PAGE.y, PAGE.w, 440];
const flakes = (x, y, w, h) => [...Array(46).keys()].map((i) => `<circle cx="${(x + (i * 0.618 + 0.13 * (i % 5)) % 1 * w).toFixed(0)}" cy="${(y + (i * i * 0.137 + i * 0.29) % 1 * h).toFixed(0)}" r="${2.5 + i % 3}" fill="#fff" opacity=".85"/>`).join("");
const hero = (cam = front(), win = WIN, r = 20) => windowed(...win, r, sky(...win, "#9cc3cc", "#e4eeee") + flakes(win[0], win[1], win[2], win[3] * 0.62) + home(cam, { board: false }).done());
export default {
  "3d": [
    { alt: "A house cut open at the front, with a heat pump in the snow outside and coloured pipes between them", draw: () => picture(home({ yaw: -24, pitch: 27, zoom: 69, at: [0.1, 0, 1.4], cx: 526, cy: 344 }).done() + scroll(0)) },
    { alt: "A film camera follows a dashed line past the four numbered stages of the heat pump", draw: () => { const s = home({ yaw: -14, pitch: 24, zoom: 73, at: [0, -0.4, 1.35], cx: 522 }); const R = [[5.3, -2.75], [4.0, -2.6], [2.35, -2.5], [0.9, -2.4], [-0.1, -2.4], [-0.55, -2.8], [0.1, -3.2], [1.55, -3.15]];
      s.line(R.map((p) => [...p, 0.03])); [R[1], R[2], R[4], R[7]].forEach(([x, y]) => s.flat(s.ring(x, y, 0.17, 24), "#fff", { stroke: C.red, sw: 5, layer: 0.6 })); STAGES.forEach((p, i) => s.pin(...p, i + 1)); s.camera(5.3, -2.75, 0.02, { size: 1.15, flip: true }); return picture(s.done() + scroll(0.5)); } },
    { alt: "A close-up of the compressor and the outdoor unit with the card of stage two", draw: () => { const s = home({ yaw: -20, pitch: 20, zoom: 160, at: [2.35, -1.2, 0.95], cx: 610, cy: 350 }); s.pin(...STAGES[1], 2, { size: 1.5, bias: -1 });
      const x = 48, y = 398, tab = [0, 1, 2, 3].map((i) => `<circle cx="${x + 40 + i * 52}" cy="${y + 40}" r="19" fill="${i === 1 ? C.red : "#e6dcc8"}"/>` + num(x + 40 + i * 52, y + 40, i + 1, i === 1 ? "#fff" : C.ink, 20)).join("");
      return picture(s.done() + `<g filter="url(#card)">${rrect(x + 28, y - 28, 310, 200, 12, "#efe5d0")}${rrect(x + 14, y - 14, 310, 210, 12, "#f7f0e1")}${rrect(x, y, 310, 226, 12, "#fffdf8")}</g>` + tab + rrect(x + 22, y + 86, 170, 16, 8, C.red) + bars(x + 22, y + 124, [266, 244, 260, 160]) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the cut-open house in the snow and a headline", draw: () => picture(page(hero() + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with four numbered notes; a hand taps note two and its text opens", draw: () => { const s = scene(front()), q = [[3.63, PY - 0.3, 0.8], [2.35, PY, 1.35], [-0.1, PY, 1.15], [1.55, PY, 0.5]].map((p) => s.P(p));
      return picture(page(hero() + q.map((p, i) => i === 1 ? "" : dot(...p, i + 1, { color: C.ink, r: 23 })).join("") + `<circle cx="${q[1][0]}" cy="${q[1][1]}" r="40" fill="${C.red}" opacity=".28"/>` + dot(...q[1], 2) + card(678, 146, 262, 3) + `<path d="M${q[1][0] - 13} 269h26l-13 17Z" fill="#fffdf8"/>` + hand(q[1][0] + 6, q[1][1] + 18, { s: 0.95 }) + bars(184, 540, [640, 690, 600, 420]))  + scroll(0.5)); } },
    { alt: "A bar chart shown in two steps, the heat pump bar turning red, and a closing picture of the house", draw: () => {
      const panel = (x, on, n) => rrect(x, 84, 340, 262, 14, "#f6eedd") + [[0.27, 46], [0.73, 162]].map(([k, h], i) => rrect(x + 340 * k - 48, 286 - h, 96, h, 6, on === i ? C.red : "#d8d0c0")).join("") + rrect(x + 24, 286, 292, 5, 2, C.ink) + [0.27, 0.73].map((k, i) => rrect(x + 340 * k - 40, 306, 80, 11, 5, on === i ? C.ink : "#b9b0a0")).join("") + dot(x + 8, 92, n, { color: on ? C.red : C.ink, r: 22 });
      return picture(page(panel(164, 0, 1) + panel(584, 1, 2) + `<path d="M524 215h32m-13-14 14 14-14 14" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` + hero(front({ zoom: 53, cy: 516, at: [-0.1, 0, 1.9] }), [164, 376, 760, 270], 16)) + scroll(1)); } },
  ],
};
