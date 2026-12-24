import { scene, C, picture as frame, page, PAGE, windowed, sky, card, scroll, bars, rrect, slider } from "../kit.mjs";
const ICE = "#eef6f6", BLUE = "#a9d6de", ROCK = "#8d8a83", ROCK2 = "#a39d90", TEAL_ROCK = "#74aaa6";
const SW = ' stroke-width=".8" stroke-linejoin="round"', picture = (svg) => frame(`<g${SW}>${svg.replaceAll(SW, "")}</g>`); // the shared stroke once instead of on every face: keeps the files small
const FRONT = { 1990: -2.0, 2010: 0.1, 2025: 2.0 }; // where the ice ended in each year (y)
const LINE = { 1990: C.navy, 2010: C.ochre };
const RIVER = [[0.1, 0.2], [0.35, -1.2], [-0.25, -2.6], [0.3, -4], [0.1, -5.45]];
// the glacier: a ribbon of ice from the back peak down to its front, thicker the further back
function ice(s, year) {
  const f = FRONT[year], old = year === 1990, w0 = old ? 1.6 : 1.2, n = 10, back = 4.4, ts = [...Array(n + 1).keys()].map((i) => back + (f - back) * i / n);
  const cross = (y, i) => { const up = Math.max(0, y - 2.6) / 1.8, h = 0.55 + (y - f) * 0.17 + up * up * 1.5, w = w0 * (i === n ? 0.86 : 1) * (1 - up * 0.72), x = Math.sin((y - 4.4) * 1.1) * 0.22; return [[-1, 0], [-0.94, 0.5], [-0.5, 0.9], [0, 1], [0.5, 0.9], [0.94, 0.5], [1, 0]].map(([a, b]) => [x + a * w, y - (i === n ? (1 - a * a) * 0.45 : 0), b * h]); };
  const cs = ts.map(cross), k = 7;
  for (let i = 0; i < n; i++) {
    const v = [...cs[i], ...cs[i + 1]], fs = [];
    for (let j = 0; j < k - 1; j++) fs.push({ i: [j, j + 1, k + j + 1, k + j], c: j === 0 || j === 5 ? BLUE : j % 2 ? ICE : "#dcecee" });
    s.mesh(v, fs, ICE, { sortAt: [0, (ts[i] + ts[i + 1]) / 2, 0.3] });
    if (i >= n - 3) s.line(cs[i].slice(1 + i % 2, 5 + i % 2).map((p) => [p[0] * 0.86, p[1], p[2] + 0.01]), "#8fc3cf", { w: 3, solid: true, layer: 1, bias: -0.45, straight: true }); // cracks near the front
    s.line([cs[i][4], cs[i + 1][4]].map((p) => [p[0], p[1], p[2] + 0.01]), "#b3ada2", { w: 0.075 * s.scale, solid: true, layer: 1, bias: -0.5, straight: true }); // the dark stripe of rubble down the ice
  }
  const c = cs[n]; // the broken front, in upright blocks
  for (let j = 0; j < k - 1; j++) s.mesh([c[j], c[j + 1], [c[j + 1][0], c[j + 1][1], 0], [c[j][0], c[j][1], 0], [0, f + 1, 0.2]], [{ i: [0, 1, 2, 3], c: j % 2 ? "#8fc8d4" : BLUE }], BLUE, { sortAt: [0, f - 0.5, 0.2] });
}
const arc = (y) => [[-1.95, y + 1.35], [-1.35, y + 0.35], [0, y - 0.35], [1.35, y + 0.35], [1.95, y + 1.35]];
// the one scene: a glacier valley with a village at its mouth. o.year = how far the ice reaches, o.lines = the old ice lines
function valley(cam, o = {}) {
  const s = scene(cam), year = o.year || 2025;
  if (o.board !== false) s.board(10.4, 11, "#dfe3bd"); else { s.flat([[-40, -16], [40, -16], [40, 9], [-40, 9]], "#cfd9a8"); s.mountain(-5.9, 6.4, 2, 2.4, "#a9cbb9", { turn: 0.3, snow: false }); s.mountain(5.9, 6.4, 2, 2.2, "#a9cbb9", { turn: 1.1, snow: false }); }
  s.flat([[-1.9, 4], [-1.95, 0], [-2, -1.6], [-1.3, -2.5], [0, -2.75], [1.3, -2.5], [2, -1.6], [1.95, 0], [1.9, 4]], "#d8cdb4"); // bare gravel the ice left behind
  s.band(year === 1990 ? RIVER.slice(1) : RIVER, 0.5, C.water);
  if (year !== 1990) { s.flat(s.ring(0.05, 0.75, 1.45, 36, 1.15), C.water, { stroke: "#8fc8d4", sw: 5, layer: 0.25 }); [[-0.7, 0.55, 0.2], [0.65, 0.2, 0.15], [0.35, 0.9, 0.12]].forEach(([x, y, r], i) => s.cone(x, y, 0, r, r * 1.5, i % 2 ? "#dcecee" : ICE, { n: 5 })); }
  s.mountain(0, 4.5, 2.1, 4.3, TEAL_ROCK, { turn: 1 });
  s.mountain(-3.2, 3.9, 1.8, 3.4, C.mint, { turn: 0.2 }); s.mountain(3.2, 3.9, 1.8, 3.1, C.mint, { turn: 0.7 });
  s.mountain(-3.6, 1.5, 1.75, 2.7, ROCK, { turn: 0.5 }); s.mountain(3.6, 1.4, 1.75, 2.5, C.sand, { turn: 0.9, snow: false });
  s.mountain(-3.75, -1.0, 1.5, 1.7, C.sand, { turn: 0.1, snow: false }); s.mountain(3.75, -1.1, 1.5, 1.8, ROCK2, { turn: 1.3, snow: false });
  ice(s, year);
  if (o.lines) for (const y of [2010, 1990]) { const a = arc(FRONT[y]); s.line(a.map((p) => [...p, 0.03]), LINE[y], { w: 9, solid: true, layer: 0.5 }); [a[0], a[4]].forEach(([x, q]) => { s.cyl(x * 0.88, q - 0.45, 0, 0.05, 0.75, LINE[y], { n: 8 }); s.ball(x * 0.88, q - 0.45, 0.82, 0.12, LINE[y], { bias: -0.05 }); }); }
  s.house(1.75, -3.9, { w: 1.15, d: 0.9, h: 0.72, roofH: 0.5 }); s.house(3.4, -4.1, { w: 1.15, d: 0.9, h: 0.72, roofH: 0.5 });
  [[-1.6, -3.7, 0.85], [-2.7, -3.2, 0.95], [-3.9, -3.6, 0.9], [-3.0, -4.6, 0.8], [2.6, -3.0, 0.8], [4.5, -3.2, 0.9], [-4.6, -4.5, 0.8]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 3 ? C.pine : C.green));
  return s;
}
const flat = (o = {}) => ({ yaw: 0, pitch: 19, zoom: 59, at: [0, 0, 1.25], cx: 544, cy: 308, ...o });
const pic = (o, cam) => sky(PAGE.x, PAGE.y, PAGE.w, 440) + valley(flat(cam), { board: false, ...o }).svg();
const top = (inner) => windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, inner);
const arrow = (x, y) => `<path d="M${x - 26} ${y}h44M${x + 4} ${y - 17}l18 17-18 17" fill="none" stroke="${C.red}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
const ROUTE = [[0.5, -5.3, 1.0], [-0.1, -3.6, 1.9], [0.15, -1.8, 2.5], [0.1, 0.2, 2.7], [0, 1.6, 2.3]];
export default {
  "3d": [
    { alt: "A glacier valley seen from its mouth: a village, a river, a lake and the ice far up between the mountains", draw: () => { const s = valley({ yaw: 22, pitch: 30, zoom: 60, at: [0, -0.2, 0.9] }); s.camera(-1.0, -4.9, 0, { size: 1.05 }); return picture(s.svg() + scroll(0)); } },
    { alt: "The camera flies up the valley along a dashed route, over two coloured lines that mark where the ice once ended", draw: () => { const s = valley({ yaw: -14, pitch: 47, zoom: 57, at: [0, -0.3, 0.8], cy: 352 }, { lines: true }); s.line(ROUTE, C.red, { layer: 2, w: 5 }); s.camera(0.12, -1.7, 2.5, { size: 1.15 }); return picture(s.svg() + scroll(0.5)); } },
    { alt: "The same valley twice: full of ice before, and with a short glacier and a lake after", draw: () => { const one = (cx, year) => valley({ yaw: 0, pitch: 40, zoom: 41, at: [0, 0, 0.8], cx, cy: 335 }, { year }).svg(); return picture(one(248, 1990) + one(770, 2025) + arrow(512, 335) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the glacier valley and a headline", draw: () => picture(page(top(pic({})) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with a slider: on the left the valley is full of ice, on the right the ice has gone back and left a lake", draw: () => picture(page(top(windowed(PAGE.x, PAGE.y, 410, 440, 0, pic({ year: 1990 })) + windowed(544, PAGE.y, 410, 440, 0, pic({}))) + slider(544, PAGE.y, 440) + bars(184, 520, [640, 700, 660, 420])) + scroll(0.5)) },
    { alt: "Three big numbers with short notes, then a closing picture of the lake and the village", nums: ["3.5 km", "50%", "38 m"], draw: () => picture(page([254, 484, 714].map((x) => bars(x, 158, [120, 84], { gap: 20 })).join("") + windowed(PAGE.x, 226, PAGE.w, 462, 0, sky(PAGE.x, 226, PAGE.w, 462, "#f0b98a", "#f8e6c4") + valley(flat({ pitch: 22, zoom: 59, at: [0, -1, 0.9], cy: 540 }), { board: false }).svg())) + scroll(1)) },
  ],
};
