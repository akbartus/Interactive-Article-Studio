import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, light, dark } from "../kit.mjs";
// the one scene: homes and a shop that pay in (left), the city hall (middle), a street and a park the city pays for (right)
const HX = 0, PAY = [[-6.1, 0.7], [-3.9, 0.7]], ON = [[3.9, 0], [7.4, 0]];
const PARTS = [C.navy, C.red, C.ochre, C.green, C.teal, C.mint, C.coral, C.sand], SHARE = [52.3, 34.1, 24.6, 16.2, 14.9, 9.8, 7.4, 24.7];
const head = (s, p, dir) => { const a = s.P([p[0] - dir * 0.34, p[1] + 0.2, 0.03]), b = s.P([p[0], p[1], 0.03]), c = s.P([p[0] - dir * 0.34, p[1] - 0.2, 0.03]); s.add(`<path d="M${[a, b, c].map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}Z" fill="${C.red}" stroke="${C.red}" stroke-width="5" stroke-linejoin="round"/>`, [0, 0, 0], { layer: 0.51 }); };
function city(cam, o = {}) {
  const s = scene(cam), near = (x, r) => Math.abs(x - cam.at[0]) * cam.zoom < PAGE.w / 2 + r * cam.zoom; // leaves out what is outside the picture
  s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], "#cfd9a8");
  s.flat([[-40, -3.1], [40, -3.1], [40, -1.75], [-40, -1.75]], "#b9b4aa"); for (let x = -16; x < 16; x += 1) if (near(x, 1)) s.flat([[x, -2.46], [x + 0.5, -2.46], [x + 0.5, -2.38], [x, -2.38]], "#fffdf8");
  s.flat([[-1.9, -1.6], [1.9, -1.6], [1.9, 1], [-1.9, 1]], "#e9dfc6");
  // behind
  [[-7.6, 3, 1.2], [-5, 3.2, 1.1], [-2.6, 3, 1.25], [2.5, 3, 1.2], [5.2, 3.3, 1.15], [8.6, 3, 1.2]].forEach(([x, y, k], i) => near(x, 0.8) && s.tree(x, y, k, i % 2 ? C.green : C.pine));
  // left: a home and a shop
  if (near(PAY[0][0], 1)) s.house(PAY[0][0], 1.3, { w: 1.7, d: 1.3 });
  const [sx] = PAY[1]; if (near(sx, 0.9)) { s.tower(sx, 1.5, 1.6, 1.2, 2.3, C.coral, { cols: 3, rows: 3 }); s.box(sx, 0.75, 0.62, 1.7, 0.35, 0.12, C.teal, { sortAt: [sx, 0.7, 0.3] }); }
  // middle: the hall
  s.hall(HX, 1, { s: 1.15 });
  // right: a fire engine's garage, a park
  if (near(ON[0][0], 1.1)) {
  s.box(ON[0][0], 1.4, 0, 1.9, 1.3, 1.35, C.cream, { sortAt: [ON[0][0], 1.4, 0.1] }); s.box(ON[0][0], 1.4, 1.35, 2.05, 1.45, 0.16, C.red, { sortAt: [ON[0][0], 1.3, 0.2] }); s.shade(ON[0][0], 1.4, 1.3, 0.9);
  [-0.46, 0.46].forEach((d) => { const q = (y0, y1, c, k) => s.wall([[-0.36, y0], [0.36, y0], [0.36, y1], [-0.36, y1]].map(([a, b]) => [ON[0][0] + d + a, 0.74 - k, b]), c, { sortAt: [ON[0][0], 1.2 - k, 0.2] }); q(0, 0.95, C.red, 0); [0.25, 0.5, 0.75].forEach((z) => q(z, z + 0.04, dark(C.red, 0.25), 0.02)); });
  }
  if (near(5.55, 1)) s.truck(5.55, 0.15, { color: C.red, s: 0.8 });
  if (near(ON[1][0], 1.5)) {
  s.flat(s.ring(ON[1][0], 0.9, 1.45, 30, 1.2), "#b5cb8d"); s.tree(ON[1][0] - 0.7, 1.4, 1.05); s.bush(ON[1][0] + 0.8, 1.3, 1.1); s.bench(ON[1][0], 0.6, { s: 1.1 }); s.lamp(ON[1][0] + 0.75, 0.4, { s: 1 }); }
  s.person(-1.35, -1.1, C.teal, { s: 1.2 });
  // money: always the same stacks of coins
  [[PAY[0][0], 9], [PAY[1][0], 6]].forEach(([x, n]) => near(x, 0.4) && s.coins(x, -0.55, n, { s: 1.15 }));
  if (o.out) { s.coins(ON[0][0], -0.55, 7, { s: 1.15 }); s.coins(ON[1][0], -0.55, 3, { s: 1.15 }); }
  const y = -1.3;
  if (o.flow === "in") { s.line([[PAY[0][0], y, 0.03], [-2.2, y, 0.03]], C.red, { straight: true, w: 7 }); head(s, [-1.85, y], 1); }
  if (o.flow === "out") { s.line([[1.0, y, 0.03], [ON[1][0], y, 0.03]], C.red, { straight: true, w: 7 }); head(s, [ON[1][0] + 0.35, y], 1); }
  if (o.vote) {
    s.coins(-0.75, -1.1, 4, { s: 1.15 });
    s.shade(0.75, -1.05, 0.55, 0.4); s.box(0.75, -1.05, 0, 0.9, 0.6, 0.72, C.teal); s.box(0.75, -1.05, 0.72, 1.0, 0.7, 0.08, light(C.teal, 0.2), { bias: -0.1 });
    s.sprite([0.75, -1.1, 0.8], `<path d="M-19 0V-46H19V0Z" fill="#fffdf8" stroke="#d8d0c0" stroke-width="1.5"/><path d="M-10-27-3-19 11-36" fill="none" stroke="${C.red}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`, { bias: -0.5 });
    s.person(1.75, -1.15, C.ochre, { s: 1.2 });
  }
  return s;
}
const top = (cam, o) => windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, sky(PAGE.x, PAGE.y, PAGE.w, 440) + city(cam, o).svg());
const cam = (x, zoom, cy = 330) => ({ yaw: 0, pitch: 15, zoom, at: [x, 0, 0.9], cx: 544, cy });
const row = (y, w, color, part) => rrect(184, y, 26, 26, 6, color) + rrect(226, y + 3, 678, 20, 6, "#ece5d6") + rrect(226, y + 3, w, 20, 6, part || color);
const split = (x, y, w, h, hot) => { const sum = SHARE.reduce((a, b) => a + b, 0); let at = x; return SHARE.map((v, i) => { const k = v / sum * w, g = rrect(at, y - (i === hot ? 8 : 0), k - 5, h + (i === hot ? 16 : 0), 5, PARTS[i]); at += k; return g; }).join(""); };
export default {
  "2d": [
    { alt: "Coins from a home and a shop flow along a red arrow into the city hall; bars below compare the sources", draw: () => picture(page(top(cam(-2.95, 88), { flow: "in" }) + rrect(184, 508, 300, 24, 8, C.ink) + row(554, 520, C.ochre, C.red) + row(594, 400, C.coral, C.ochre) + row(634, 178, C.teal, C.ochre)) + scroll(0)) },
    { alt: "From the city hall the coins go out to the fire station and the park; a bar below is split into eight parts", draw: () => picture(page(top(cam(4, 80, 338), { flow: "out", out: true }) + rrect(184, 508, 300, 24, 8, C.ink) + split(184, 562, 725, 44, 1) + bars(184, 634, [640, 520])) + scroll(0.5)) },
    { alt: "In front of the city hall a resident stands by a small stack of coins, next to a ballot box; a timeline below ends at the vote", draw: () => picture(page(top(cam(0, 106, 326), { vote: true }) + rrect(184, 508, 300, 24, 8, C.ink) + rrect(232, 581, 621, 8, 4, "#d8d0c0") + rrect(232, 581, 414, 8, 4, C.red) + [0, 1, 2, 3].map((i) => `<circle cx="${232 + i * 207}" cy="585" r="${i === 2 ? 27 : 15}" fill="${i < 3 ? C.red : "#fffdf8"}" stroke="${i < 3 ? "#fffdf8" : "#b9b0a0"}" stroke-width="5"/>`).join("") + `<path d="M634 586l9 9 17-20" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` + [0, 1, 2, 3].map((i) => rrect(182 + i * 207, 630, 100, 10, 5, i === 2 ? C.ink : "#b9b0a0") + rrect(197 + i * 207, 652, 70, 10, 5, "#cfc7b8")).join("")) + scroll(1)) },
  ],
};
