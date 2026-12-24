import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, mix } from "../kit.mjs";
// the template's example data: share of commute trips in 2015 and 2025, in %. Red = bus & tram in 2025, "the surprise"
const DATA = [["car", 58, 41], ["bus", 22, 18], ["bike", 6, 14], ["walk", 9, 10], ["home", 5, 17]], HOT = 1;
const PALE = "#d9cfbb", K = 0.075, GAP = 2.35, gx = (i) => (i - 2) * GAP, fade = (c) => mix(c, "#efe6d2", 0.62);

/* ── objects only this template has ── */
function bus(s, x, y, k = 1) {
  s.shade(x, y, 0.95 * k, 0.4 * k);
  [-0.5, 0.52].forEach((a) => s.box(x + a * k, y - 0.27 * k, 0, 0.27 * k, 0.1 * k, 0.27 * k, C.ink, { sortAt: [x, y, 0], bias: -0.02 }));
  s.box(x, y, 0.14 * k, 1.75 * k, 0.56 * k, 0.8 * k, C.red, { sortAt: [x, y, 0.1], bias: -0.01, top: C.cream });
  [-0.64, -0.3, 0.04, 0.38].forEach((a) => s.wall([[a - 0.13, 0.5], [a + 0.13, 0.5], [a + 0.13, 0.8], [a - 0.13, 0.8]].map(([u, v]) => [x + u * k, y - 0.29 * k, v * k]), C.sky, { sortAt: [x, y - 0.3, 0.3] }));
  s.wall([[0.58, 0.24], [0.8, 0.24], [0.8, 0.8], [0.58, 0.8]].map(([u, v]) => [x + u * k, y - 0.29 * k, v * k]), C.sky, { sortAt: [x, y - 0.3, 0.3] });
}
function bike(s, x, y, k = 1) {
  const p = (u, v) => [x + u * k, y, v * k], w = 0.065 * k * s.scale, o = { solid: true, straight: true, layer: 1, w }, wheel = (u) => [...Array(29).keys()].map((i) => p(u + 0.29 * Math.cos(i / 14 * Math.PI), 0.32 + 0.29 * Math.sin(i / 14 * Math.PI)));
  s.shade(x, y, 0.62 * k, 0.1 * k);
  [-0.42, 0.42].forEach((u) => s.line(wheel(u), C.ink, { ...o, bias: -0.1 }));
  s.line([p(-0.42, 0.32), p(-0.2, 0.74), p(0.28, 0.74), p(-0.04, 0.32), p(-0.42, 0.32)], C.green, { ...o, bias: -0.2 });
  s.line([p(-0.04, 0.32), p(-0.24, 0.86)], C.green, { ...o, bias: -0.2 }); s.line([p(0.42, 0.32), p(0.26, 0.9), p(0.42, 0.94)], C.green, { ...o, bias: -0.2 });
  s.line([p(-0.36, 0.88), p(-0.14, 0.88)], C.ink, { ...o, w: w * 1.4, bias: -0.3 });
}
// the five ways to commute, one in front of each pair of columns
function mode(s, i, x, y, k = 1) {
  if (i === 0) s.car(x, y, { color: C.navy, s: 1.15 * k });
  if (i === 1) bus(s, x, y, k);
  if (i === 2) bike(s, x, y, 1.05 * k);
  if (i === 3) { s.person(x - 0.26 * k, y, C.ochre, { s: 1.2 * k }); s.person(x + 0.26 * k, y, C.mint, { s: 1.2 * k }); }
  if (i === 4) s.house(x, y, { w: 1.15 * k, d: 0.8 * k, h: 0.62 * k, roofH: 0.42 * k, roof: C.ochre, wall: "#ecd9b0", chimney: false });
}
// the one scene: a pair of columns for each way of commuting (pale 2015, solid 2025), its vehicle in front
function commute(cam, o = {}) {
  const s = scene(cam);
  if (o.board !== false) s.board(12.8, 7.2, C.cream); else s.flat([[-40, -14], [40, -14], [40, 6], [-40, 6]], "#ecdfbf");
  s.flat([[-5.95, 0.85], [5.95, 0.85], [5.95, 2.35], [-5.95, 2.35]], "#eadcc0"); // the baseline strip of the chart
  DATA.forEach(([, a, b], i) => {
    const c = i === HOT ? C.red : C.teal, off = o.focus && i !== HOT;
    [[-0.42, a, PALE], [0.42, b, c]].forEach(([d, v, col]) => { s.shade(gx(i) + d, 1.6, 0.46, 0.44); s.box(gx(i) + d, 1.6, 0, 0.74, 0.74, v * K, off ? fade(col) : col); });
    mode(s, i, gx(i), -0.5);
  });
  return s;
}

/* ── the same data as a flat chart. state 1: 2015 only, 2: 2025 beside it, 3: only the red column stays bright ── */
function flatChart(x, y, w, h, state, r = 5) {
  const g = w / 5, bw = g * 0.34;
  return DATA.map(([, a, b], i) => { const cx = x + (i + 0.5) * g, H = (v) => v / 58 * h, off = state === 3 && i !== HOT, one = (d, v, c) => rrect(cx + d - bw / 2, y + h - H(v), bw, H(v), r, off ? fade(c) : c); return one(-bw * 0.54, a, PALE) + (state > 1 ? one(bw * 0.54, b, i === HOT ? C.red : C.teal) : ""); }).join("") + rrect(x, y + h, w, r > 3 ? 5 : 3, 1.5, C.ink);
}
const icons = (x, y, w, zoom) => { const s = scene({ yaw: 0, pitch: 0, zoom, at: [0, 0, 0], cx: x + w / 2, cy: y }); DATA.forEach((_, i) => mode(s, i, (i - 2) * w / 5 / zoom, 0)); return s.svg(); };
const carIcon = (cx, cy) => { const s = scene({ yaw: 0, pitch: 0, zoom: 62, at: [0, 0, 0], cx, cy }); mode(s, 0, 0, 0, 0.95); return s.svg(); };
// small pictures of the steps of a chart (draw(x, y, w, h, step) fills each); `on` = the step on screen now. Also used by the other data templates
export function stepCards(x, y, w, h, gap, on, draw, o = {}) {
  let out = "";
  for (let i = 0; i < 3; i++) {
    const X = x + (o.down ? 0 : i * (w + gap)), Y = y + (o.down ? i * (h + gap) : 0), now = i + 1 === on;
    out += `<g filter="url(#card)">${rrect(X, Y, w, h, 12, "#fffdf8", `stroke="${now ? C.red : "#e2d8c4"}" stroke-width="${now ? 6 : 3}"`)}</g>` + draw(X + w * 0.1, Y + h * 0.16, w * 0.8, h * 0.66, i + 1);
    if (i < 2) out += o.down ? `<path d="M${X + w / 2 - 11} ${Y + h + gap / 2 - 5}l11 11 11-11" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="M${X + w + gap / 2 - 5} ${Y + h / 2 - 11}l11 11-11 11" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return out;
}

const ROUTE = [[-5.7, -2.75], [-4.7, -2.65], [-2.35, -2.65], [0, -2.65], [2.35, -2.65], [4.7, -2.65], [5.7, -2.75]].map((p) => [...p, 0.04]);
const front = (x, y, w, h, zoom, cy) => windowed(x, y, w, h, 20, sky(x, y, w, h) + commute({ yaw: 0, pitch: 19, zoom, at: [0, 0, 1.5], cx: 544, cy }, { board: false }).svg());
export default {
  "3d": [
    { alt: "Five pairs of columns on a board, one pair for each way of commuting, seen from above", draw: () => { const s = commute({ yaw: 22, pitch: 35, zoom: 62, at: [0, 0, 1.2], cx: 528 }); s.camera(3.4, 1.6, 3.1); return picture(s.svg() + scroll(0)); } },
    { alt: "The film camera moves along a dashed line past all five pairs of columns", draw: () => { const s = commute({ yaw: 7, pitch: 31, zoom: 71, at: [0, -0.2, 1.4], cx: 528 }); s.line(ROUTE); DATA.forEach((_, i) => i !== 2 && s.pin(gx(i), -2.65, 0.04, i + 1, { size: 0.85 })); s.camera(0, -2.65, 0.04); return picture(s.svg() + scroll(0.5)); } },
    { alt: "Close to the bus: its red column stands out, the other columns are pale", draw: () => { const s = commute({ yaw: -9, pitch: 24, zoom: 101, at: [-1.78, 0, 1.95], cx: 530 }, { focus: true }); const p = s.P([gx(1) + 0.42, 1.6, 18 * K]); return picture(s.svg() + `<path d="M${p[0]} ${p[1] - 30}l-24-32h14v-52h20v52h14Z" fill="${C.red}" stroke="#fffdf8" stroke-width="5" stroke-linejoin="round" paint-order="stroke"/>` + card(690, 96, 290, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the columns and the five ways of commuting, and a headline", draw: () => picture(page(front(PAGE.x, PAGE.y, PAGE.w, 440, 65, 300) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same numbers as a flat chart, with three small pictures showing how it changes from step to step", draw: () => picture(page(rrect(184, 76, 330, 20, 8, C.ink) + flatChart(184, 116, 720, 240, 2) + icons(184, 420, 720, 50) + stepCards(184, 458, 208, 150, 48, 2, (x, y, w, h, n) => flatChart(x, y, w, h, n, 2)) + bars(184, 634, [640, 600, 420])) + scroll(0.5)) },
    { alt: "A big number above a closing picture of the same columns", nums: ["58% → 41%"], draw: () => picture(page(carIcon(440, 188) + bars(510, 150, [170, 120], { h: 12 }) + front(184, 204, 720, 360, 56, 412) + bars(184, 596, [700, 660, 690, 480])) + scroll(1)) },
  ],
};
