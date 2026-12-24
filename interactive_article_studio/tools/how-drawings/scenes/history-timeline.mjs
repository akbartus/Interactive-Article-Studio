import { scene, C, W, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, num, slider, cameraSvg, dark } from "../kit.mjs";
const BRICK = "#b5583f", SLATE = "#5b6f7a", STONE = "#d8cdb8", LAND = "#d9dcb0";
// parts of one object share one sorting point and are drawn in the order they are written
const group = (x, y, z = 0.1, b = 0) => { let i = 0; return (o = {}) => ({ sortAt: [x, y, z], bias: b - 0.004 * i++, ...o }); };
const face = (s, q, color, o, always) => { const p = q.map(s.P); if (!always && (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) >= 0) return; s.add(`<polygon points="${p.map((v) => v[0].toFixed(1) + "," + v[1].toFixed(1)).join(" ")}" fill="${color}"/>`, o.sortAt, o); };
const front = (s, x, y, w, z, h, c, o) => face(s, [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y, z + h], [x - w / 2, y, z + h]], c, o);
// smaller files: pieces outside the picture window are dropped, the shared outline is written once, points are written as steps
const slim = (svg, x0, x1) => `<g stroke-width=".8" stroke-linejoin="round">` + svg.replace(/<polygon points="([^"]*)"[^>]*>\n?/g, (m, p) => { const X = p.split(" ").map((q) => +q.split(",")[0]); return Math.max(...X) < x0 || Math.min(...X) > x1 ? "" : m; }).replace(/ stroke-width=".8" stroke-linejoin="round"/g, "").replace(/<polygon points="([^"]*)"/g, (m, p) => { const v = p.split(" ").map((q) => q.split(",").map((n) => Math.round(n * 10))), r = (n) => (n < 0 ? "" : " ") + String(n / 10).replace(/^(-?)0\./, "$1."); return `<path d="M${v[0][0] / 10} ${v[0][1] / 10}l` + v.slice(1).map((q, i) => r(q[0] - v[i][0]) + r(q[1] - v[i][1])).join("").trim() + `z"`; }) + "</g>";
// many small tiles on the ground as one shape
const tiles = (s, list, color) => s.add(`<path d="${list.map(([a, b, c, d]) => "M" + [[a, b], [c, b], [c, d], [a, d]].map(([x, y]) => s.P([x, y, 0]).map((v) => v.toFixed(1)).join(" ")).join("L") + "Z").join("")}" fill="${color}"/>`, [0, 0, 0], { layer: 0.2 });
const smoke = (s, x, y, z, k = 1) => s.sprite([x, y, z], [[0, -12, 11], [14, -30, 15], [36, -46, 19], [66, -56, 22]].map(([a, b, r], i) => `<circle cx="${a}" cy="${b}" r="${r}" fill="#8d8a86" opacity="${0.75 - i * 0.14}"/>`).join(""), { size: k, bias: -0.6 });

function windmill(s, x, y, z) {
  const g = group(x, y, 2);
  const n = 14, lo = s.ring(x, y, 0.42, n), hi = s.ring(x, y, 0.27, n); s.mesh([...lo.map((p) => [...p, z]), ...hi.map((p) => [...p, z + 1])], [...lo.map((_, i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]), lo.map((_, i) => n + i)], C.cream, g()); s.cyl(x, y, z + 1, 0.32, 0.08, C.wood, g({ n })); s.cone(x, y, z + 1.08, 0.31, 0.4, C.red, g({ n }));
  front(s, x, y - 0.42, 0.2, z, 0.4, C.wood, g());
  s.sprite([x, y - 0.35, z + 1.08], [20, 110, 200, 290].map((a) => `<g transform="rotate(${a})"><path d="M0 0V-58" stroke="${C.ink}" stroke-width="4"/><path d="M2-14h13v-42H2Z" fill="#fffdf8" stroke="${C.ink}" stroke-width="2"/></g>`).join("") + `<circle r="5" fill="${C.ink}"/>`, g({ bias: -0.3 }));
}
function lighthouse(s, x, y) {
  const g = group(x, y, 0.4, -0.2);
  s.cyl(x, y, 0.2, 0.42, 0.16, C.stone, g({ n: 20 })); [0, 1, 2, 3].forEach((i) => s.cyl(x, y, 0.36 + i * 0.4, 0.3 - i * 0.025, 0.4, i % 2 ? C.red : C.white, g({ n: 20 })));
  s.cyl(x, y, 1.96, 0.32, 0.07, C.ink, g({ n: 20 })); s.cyl(x, y, 2.03, 0.17, 0.28, "#ffe2a0", g({ n: 16 })); s.cone(x, y, 2.31, 0.26, 0.26, C.red, g({ n: 16 }));
}
function warehouse(s, now) {
  const x = 0.75, y = 1.6, g = group(x, y);
  s.shade(x, y, 1.3, 0.8); s.box(x, y, 0, 2, 1.2, 1.05, STONE, g());
  [-0.68, -0.23, 0.23, 0.68].forEach((u, i) => { front(s, x + u, y - 0.61, 0.24, 0.62, 0.26, now ? "#ffd56b" : SLATE, g()); front(s, x + u, y - 0.61, i === 1 || i === 2 ? 0.3 : 0.24, i === 1 || i === 2 ? 0 : 0.18, i === 1 || i === 2 ? 0.46 : 0.26, now ? C.teal : i === 1 || i === 2 ? C.wood : SLATE, g()); });
  s.gable(x, y, 1.05, 2.2, 1.36, 0.62, SLATE, g({ end: STONE }));
}
const hull = (s, x, y, l, w, h, c, g, top = C.wood) => { s.shade(x, y, l * 0.52, w * 0.7); s.prism([[-0.5, -0.4], [0.32, -0.5], [0.5, 0], [0.32, 0.5], [-0.5, 0.4]].map(([a, b]) => [x + a * l, y + b * w]), 0, h, c, g({ top })); };
function schooner(s, x, y) {
  const g = group(x, y); hull(s, x, y, 2.5, 0.62, 0.36, C.navy, g);
  [[-0.5, 1.7], [0.35, 1.9]].forEach(([a, h]) => { s.cyl(x + a, y, 0.36, 0.035, h, C.wood, g({ n: 8 })); face(s, [[x + a - 0.62, y, 0.55], [x + a - 0.05, y, 0.5], [x + a - 0.05, y, h + 0.15], [x + a - 0.42, y, h - 0.25]], "#fffaf0", g(), true); });
  face(s, [[x + 1.25, y, 0.42], [x + 0.42, y, 0.55], [x + 0.4, y, 2.05]], "#f1e4ca", g(), true);
}
function yacht(s, x, y, k = 1) { const g = group(x, y); hull(s, x, y, 1.25 * k, 0.4 * k, 0.22 * k, C.white, g); s.cyl(x + 0.05, y, 0.2 * k, 0.025, 1.5 * k, C.ink, g({ n: 8 })); face(s, [[x - 0.52 * k, y, 0.34 * k], [x, y, 0.34 * k], [x, y, 1.6 * k]], C.white, g(), true); face(s, [[x + 0.55 * k, y, 0.3 * k], [x + 0.1, y, 0.36 * k], [x + 0.08, y, 1.45 * k]], C.coral, g(), true); }
function steamer(s, x, y) {
  const g = group(x, y); hull(s, x, y, 2.9, 0.8, 0.42, C.ink, g, C.wood); s.box(x - 0.15, y, 0.42, 1.3, 0.5, 0.32, C.cream, g());
  [-0.55, -0.2, 0.15].forEach((u) => front(s, x + u, y - 0.255, 0.16, 0.52, 0.12, C.navy, g())); [-0.4, 0.1].forEach((u) => { s.cyl(x + u, y, 0.74, 0.13, 0.5, C.red, g({ n: 14 })); s.cyl(x + u, y, 1.24, 0.135, 0.12, C.ink, g({ n: 14 })); }); smoke(s, x + 0.1, y, 1.36, 0.8);
}
const BOX = [C.red, C.teal, C.ochre, "#4c7f9b"];
function freighter(s, x, y) {
  const g = group(x, y); hull(s, x, y, 3.3, 0.9, 0.42, C.navy, g, C.stone); s.box(x - 1.3, y, 0.42, 0.42, 0.66, 0.95, C.white, g()); [0.72, 1.02].forEach((z) => front(s, x - 1.3, y - 0.34, 0.3, z, 0.14, C.navy, g()));
  for (let j = 0; j < 2; j++) for (let i = 0; i < 3 - j; i++) s.box(x - 0.68 + i * 0.62, y, 0.42 + j * 0.28, 0.58, 0.6, 0.27, BOX[(i + j * 2) % 4], g());
}
function crane(s, x) {
  const g = group(x, 0.25, 0.5), c = C.red, b = (a, y, z, w, d, h) => s.box(x + a, y, z, w, d, h, c, g());
  b(-0.42, 0.62, 0, 0.12, 0.12, 2); b(0.42, 0.62, 0, 0.12, 0.12, 2); b(0, 0.62, 1.1, 0.8, 0.1, 0.1); b(-0.42, -0.1, 0, 0.12, 0.12, 2); b(0.42, -0.1, 0, 0.12, 0.12, 2); b(0, -0.1, 1.1, 0.8, 0.1, 0.1);
  b(0, 0.25, 2, 1, 0.95, 0.12); s.box(x, -0.35, 2.12, 0.3, 3, 0.16, c, g()); s.box(x, 0.5, 2.28, 0.5, 0.5, 0.34, C.cream, g());
  s.box(x, -1.6, 1.3, 0.02, 0.02, 0.82, C.ink, g()); s.box(x, -1.6, 1.04, 0.58, 0.5, 0.27, C.ochre, g());
}
function train(s, x, y) {
  const g = group(x, y, 0.2), wheel = (u) => s.box(x + u, y - 0.02, 0.02, 0.2, 0.42, 0.16, C.ink, g());
  s.shade(x, y, 1.9, 0.3);
  [-1.45, -0.45].forEach((u) => { wheel(u - 0.28); wheel(u + 0.28); s.box(x + u, y, 0.16, 0.9, 0.42, 0.42, C.ochre, g({ top: C.wood })); [-0.27, 0, 0.27].forEach((k) => front(s, x + u + k, y - 0.215, 0.17, 0.32, 0.17, C.cream, g())); });
  wheel(0.4); wheel(0.75); wheel(1.1); s.box(x + 0.75, y, 0.16, 1.05, 0.38, 0.14, C.red, g()); s.box(x + 0.42, y, 0.3, 0.4, 0.42, 0.46, C.navy, g({ top: C.ink })); front(s, x + 0.42, y - 0.215, 0.2, 0.48, 0.18, C.cream, g());
  s.box(x + 0.95, y, 0.3, 0.68, 0.3, 0.28, C.navy, g()); s.cyl(x + 1.12, y, 0.56, 0.07, 0.26, C.ink, g({ n: 10 })); smoke(s, x + 1.12, y, 0.82, 0.62);
}
function factory(s) {
  const x = 3.05, y = 1.7, g = group(x, y); s.shade(x, y, 1.3, 0.8);
  [[-0.55, 2.15], [0.1, 2.45]].forEach(([u, h]) => { s.cyl(x + u, y + 0.4, 0, 0.15, h, BRICK, g({ n: 14 })); s.cyl(x + u, y + 0.4, h, 0.17, 0.14, C.ink, g({ n: 14 })); });
  s.box(x, y, 0, 2, 1.2, 0.95, BRICK, g());
  [0, 1, 2].forEach((i) => { const a = x - 1 + i * 0.667, b = a + 0.667, v = [[a, y - 0.6, 0.95], [b, y - 0.6, 0.95], [a, y - 0.6, 1.4], [a, y + 0.6, 0.95], [b, y + 0.6, 0.95], [a, y + 0.6, 1.4]]; s.mesh(v, [{ i: [0, 1, 2], c: BRICK }, { i: [3, 4, 5], c: BRICK }, [1, 4, 5, 2], [0, 2, 5, 3]], SLATE, g()); });
  [-0.72, -0.36, 0.36, 0.72].forEach((u) => front(s, x + u, y - 0.61, 0.2, 0.36, 0.36, "#ffd56b", g())); front(s, x, y - 0.61, 0.36, 0, 0.62, C.ink, g());
  smoke(s, x - 0.55, y + 0.4, 2.28, 0.9); smoke(s, x + 0.1, y + 0.4, 2.58, 0.9);
}
// the one scene: the same harbour in 1825, 1870, 1910, 1965 or 2025. Hill, windmill, cottage and shore never move.
function harbour(cam, year, o = {}) {
  const s = scene(cam), wide = o.board === false, X = wide ? 40 : 4.5, F = wide ? -14 : -3.5, B = wide ? 9 : 3.5, quay = year > 1825;
  if (cam.zoom < 48) for (const k of ["cyl", "cone"]) { const draw = s[k]; s[k] = (x, y, z, r, h, c, q = {}) => draw(x, y, z, r, h, c, { ...q, n: Math.max(8, Math.round((q.n || 24) * 0.6)) }); } // small pictures need fewer corners
  if (!wide) s.board(9, 7, LAND); else s.flat([[-X, F], [X, F], [X, B], [-X, B]], LAND);
  if (wide) s.flat([[-X, 5.5], [X, 5.5], [X, B], [-X, B]], "#b9cda0");
  if (!quay) s.flat([[-X, -0.75], [X, -0.75], [X, 0.25], [-X, 0.25]], C.sand);
  s.flat([[-X, F], [X, F], [X, -0.5], [-X, -0.5]], C.water);
  [[-3.3, -2.4], [-0.6, -2.9], [1.6, -2.5], [2.6, -1.1]].forEach(([x, y]) => s.flat([[x, y], [x + 0.7, y], [x + 0.7, y + 0.05], [x, y + 0.05]], "#9fd0d2"));
  if (quay) { s.flat([[-X, -0.2], [X, -0.2], [X, 0.85], [-X, 0.85]], year === 2025 ? "#ead9b8" : "#cfc4ae"); s.box(0, -0.35, 0, X * 2, 0.3, 0.16, C.stone, { layer: 0.6 }); }
  if (year === 1870 || year === 1910) { const n = wide ? 12 : 4.5; const q = []; for (let x = -n + 0.15; x < n; x += 0.34) q.push([x, 0.12, x + 0.12, 0.62]); tiles(s, q, C.wood); [0.22, 0.5].forEach((y) => s.flat([[-n, y], [n, y], [n, y + 0.05], [-n, y + 0.05]], C.ink)); }
  // always there: hill with windmill, cottage, trees
  const n = 18, r0 = s.ring(-1.75, 2.35, 1.35, n, 0.95), r1 = s.ring(-1.75, 2.35, 0.62, n, 0.45); s.shade(-1.75, 2.35, 1.45, 1);
  s.mesh([...r0.map((p) => [...p, 0]), ...r1.map((p) => [...p, 0.85])], [...r0.map((_, i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]), r1.map((_, i) => n + i)], "#8fb47a", { sortAt: [-1.75, 2.35, 0.1] });
  windmill(s, -1.75, 2.35, 0.85);
  s.house(-3.4, 1.25, { w: 1.35, d: 1.05, h: 0.8, roofH: 0.55 });
  [[-4.05, 2.9, 0.95], [-3.2, 2.95, 0.8]].forEach(([x, y, k], i) => s.tree(x, y, k, i ? C.green : C.pine));
  if (year === 1825) {
    const g = group(0.3, -1.2); s.box(0.3, -1.25, 0.14, 0.5, 1.7, 0.08, C.wood, g()); [-0.6, -1.25, -2].forEach((y) => [0.06, 0.54].forEach((x) => s.box(x, y, 0, 0.08, 0.08, 0.32, dark(C.wood, 0.25), g())));
    s.house(0.7, 1.5, { w: 1.15, d: 0.95, h: 0.62, roofH: 0.5, wall: C.sand, roof: C.ochre, doorColor: C.wood }); s.house(2.5, 1.3, { w: 1.05, d: 0.9, h: 0.6, roofH: 0.48, wall: C.cream, roof: C.wood, doorColor: C.teal });
    [[1.6, 2.7, 1], [3.6, 2.5, 1.1], [0.3, 2.9, 0.85], [3.9, 1.1, 0.8]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 2 ? C.pine : C.green));
    s.boat(-1.45, -1.7, { s: 0.85 }); s.boat(2.1, -1.75, { s: 0.85, color: C.teal }); s.person(1.4, 0.35, C.coral, { s: 0.8 });
  } else {
    s.box(3.75, -1.6, 0, 0.55, 2.3, 0.2, C.stone, { sortAt: [3.75, -1.2, 0] }); lighthouse(s, 3.75, -2.4); warehouse(s, year === 2025);
  }
  if (year === 1870) { [2.4, 3.3].forEach((x, i) => s.house(x, 1.75, { w: 0.85, d: 1, h: 0.95, roofH: 0.45, wall: i ? C.cream : C.sand, roof: SLATE, doorColor: C.teal })); s.tree(4, 2.9, 0.9); train(s, -0.6, 0.37); schooner(s, 0.4, -1.7); }
  if (year === 1910) { factory(s); steamer(s, 0.4, -1.75); train(s, -1.3, 0.37); }
  if (year === 1965) { crane(s, 1.5); freighter(s, 1.0, -1.75); [[2.75, 1.2, 3], [3.55, 1.2, 2], [3.15, 2.1, 3], [3.95, 2.1, 2]].forEach(([x, y, k], c) => { const g = group(x, y); s.shade(x, y, 0.5, 0.4); for (let j = 0; j < k; j++) s.box(x, y, j * 0.33, 0.72, 0.6, 0.32, BOX[(j + c) % 4], g()); }); s.truck(-1.3, 0.35, { s: 0.6, color: C.teal }); }
  if (year === 2025) { s.tower(2.45, 2.5, 0.8, 0.8, 2.6, C.teal); s.tower(3.65, 2.35, 0.85, 0.85, 2, C.mint); s.tower(3.05, 1.45, 0.75, 0.6, 1.0, C.coral); s.bush(-0.9, 0.5, 0.6); s.bush(2.2, 0.5, 0.6); s.bush(3.9, 0.5, 0.6); s.lamp(-2.2, 0.15, { s: 0.6 }); s.lamp(1.5, 0.15, { s: 0.6 }); s.person(-1.5, 0.3, C.coral, { s: 0.8 }); s.person(0.1, 0.3, C.ochre, { s: 0.8 }); yacht(s, -1.2, -1.6); yacht(s, 0.7, -2.1); yacht(s, 2.4, -1.5, 0.9); }
  return s;
}
const year = (x, y, n, on) => `<g filter="url(#card)">${rrect(x - 44, y - 20, 88, 40, 20, on ? C.red : "#fffdf8")}</g>` + num(x, y, n, on ? "#fff" : C.ink, 25);
const flat = (y, x, top, w, h, r, z, ax = 0, a, b) => windowed(x, top, w, h, r, sky(x, top, w, h, a, b) + harbour({ yaw: 0, pitch: 13, zoom: z, at: [ax, 0, 0.9], cx: x + w / 2, cy: top + h * 0.6 }, y, { board: false }).svg().replace(/^[^]*$/, (v) => slim(v, x, x + w)));
const YAW = -22, YEARS = [1825, 1870, 1910, 1965, 2025];
export default {
  "3d": [
    { alt: "A small fishing harbour in 1825 with a cottage, a windmill on a hill, a wooden jetty and two boats", draw: () => { const s = harbour({ yaw: YAW, pitch: 32, zoom: 80, at: [0, 0, 0.6], cx: 530, cy: 358 }, 1825); s.camera(-3.6, -2.4, 0.1, { size: 1.15 }); return picture(s.svg() + year(120, 110, 1825, true) + scroll(0)); } },
    { alt: "The camera follows a dated line past the same harbour in 1870, 1910 and 1965", draw: () => {
      const one = (y, cx, cy, zoom) => harbour({ yaw: YAW, pitch: 32, zoom, at: [0, 0, 0.6], cx, cy }, y).svg().replace(/^[^]*$/, (v) => slim(v, 0, W));
      return picture(one(1870, 180, 200, 29) + one(1965, 868, 200, 29) + one(1910, 522, 330, 43) + `<path d="M24 330C60 380 110 410 180 420S360 610 522 622S780 460 868 420S990 370 1020 330" fill="none" stroke="${C.red}" stroke-width="6" stroke-dasharray="14 13" stroke-linecap="round"/>` + year(180, 420, 1870) + year(868, 420, 1965) + year(522, 622, 1910, true) + `<g transform="translate(346 556) scale(1.1)">${cameraSvg()}</g>` + scroll(0.5)); } },
    { alt: "The harbour in 1825 and in 2025 side by side; pins mark the cottage and the windmill that are still there", draw: () => {
      const one = (y, cx) => { const s = harbour({ yaw: YAW, pitch: 32, zoom: 44, at: [0, 0, 0.6], cx, cy: 290 }, y); s.pin(-3.4, 1.25, 1.35, 1, { size: 0.85 }); s.pin(-1.75, 2.35, 2.5, 2, { size: 0.85 }); return slim(s.svg(), 0, W); };
      return picture(one(1825, 268) + one(2025, 772) + year(150, 478, 1825) + year(654, 478, 2025, true) + card(387, 530, 280, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the harbour today and a headline", draw: () => picture(page(flat(2025, PAGE.x, PAGE.y, PAGE.w, 440, 20, 88)) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420]) + scroll(0)) },
    { alt: "A vertical timeline: the same harbour in 1870, 1910 and 1965, each with a date and a short text", draw: () => picture(page(rrect(271, 40, 6, 648, 0, C.sand) + [1870, 1910, 1965].map((y, i) => { const t = 62 + i * 208; return flat(y, 344, t, 330, 188, 12, 36, 0) + year(274, t + 94, y, i === 1) + rrect(704, t + 30, 150, 16, 8, i === 1 ? C.red : C.ink) + bars(704, t + 66, [214, 200, 210, 130]); }).join("")) + scroll(0.5)) },
    { alt: "A slider over one view of the harbour, 1825 on the left and 2025 on the right, and an evening picture below", draw: () => {
      const z = 82, top = PAGE.y, h = 380, m = 544, view = (y) => sky(PAGE.x, top, PAGE.w, h) + harbour({ yaw: 0, pitch: 13, zoom: z, at: [0, 0, 0.9], cx: m, cy: top + h * 0.62 }, y, { board: false }).svg().replace(/^[^]*$/, (v) => slim(v, y === 2025 ? m : PAGE.x, y === 2025 ? PAGE.x + PAGE.w : m));
      return picture(page(windowed(PAGE.x, top, PAGE.w, h, 20, view(1825) + windowed(m, top, PAGE.x + PAGE.w - m, h, 0, view(2025))) + slider(m, top, h) + year(214, 82, 1825) + year(874, 82, 2025, true) + bars(184, 444, [500, 330]) + flat(2025, PAGE.x, 496, PAGE.w, 192, 0, 41, 0, "#e79a74", "#f8dfae") + rrect(PAGE.x, 496, PAGE.w, 192, 0, "#c8552f", 'opacity=".2"')) + scroll(1)); } },
  ],
};
