import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, mix } from "../kit.mjs";
import { stepCards } from "./data-story.mjs";
// the template's example data. Main chart: new homes in eight districts, sorted; the leader is red in every picture
const HOMES = [640, 610, 520, 470, 380, 210, 190, 160];
const COMMUTE = [[14, C.ochre], [41, C.teal], [18, C.mint], [17, C.navy], [10, C.stone]]; // the ring chart, in %
const RENT = [780, 810, 845, 880, 920, 905, 960, 1050, 1120, 1170, 1240];                 // the line, 2015-2025
const BUDGET = [[-0.75, 182, C.teal], [0.45, 146, C.mint], [1.35, 88, C.ochre]];           // the balls: area = spending
const fade = (c) => mix(c, "#efe6d2", 0.62);
// places on the ring: front, right, back right, back, back left, left
const STOPS = [[0, -3.7], [4.3, -1.3], [3.6, 2.6], [0, 4.1], [-3.6, 2.6], [-4.3, -1.3]];

function mainChart(s, [x, y]) { s.flat(s.rect(x, y, 4, 1.1), "#eadcc0"); HOMES.forEach((v, i) => { const X = x + (i - 3.5) * 0.47; s.shade(X, y, 0.24, 0.24); s.box(X, y, 0, 0.36, 0.5, v / 640 * 2.1, i ? C.teal : C.red); }); }
function ringChart(s, [x, y], F, k = 1) { // thick donut lying on a low plate, the bike slice raised
  s.shade(x, y, 1.4 * k, 1.35 * k); let a = -100;
  COMMUTE.forEach(([v, c], i) => { const b = a + v * 3.6, n = Math.ceil(v / 2.5) + 1, arc = (r) => [...Array(n + 1).keys()].map((j) => { const t = (a + (b - a) * j / n) * Math.PI / 180; return [x + r * k * Math.cos(t), y + r * k * Math.sin(t)]; });
    const out = arc(1.25), inn = arc(0.55), h = i ? 0.32 : 0.6;
    for (let j = 0; j < n; j++) s.prism([out[j], out[j + 1], inn[j + 1], inn[j]], 0, h, F(c), { bias: i ? 0 : -0.05 });
    a = b; });
}
function people(s, [x, y], F) { for (let r = 1; r >= 0; r--) for (let i = 0; i < 4; i++) s.person(x + (i - 1.5) * 0.52, y + (r - 0.5) * 0.75, F(i === 0 ? C.ochre : C.mint), { s: 1.15 }); } // one in four
function lineChart(s, [x, y], F) {
  const X = (i) => 30 + i * 25, Y = (v) => 165 - (v - 700) / 540 * 130, d = RENT.map((v, i) => `${X(i)} ${Y(v).toFixed(1)}`).join("L");
  s.sign(x, y, 3.1, 2, { z: 0.6, svg: `<path d="M${d}L${X(10)} 175L30 175Z" fill="${F(C.mint)}" opacity=".45"/><path d="M24 20V175H290" fill="none" stroke="#b9b0a0" stroke-width="4"/><path d="M${d}" fill="none" stroke="${F(C.teal)}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(10)}" cy="${Y(1240)}" r="10" fill="${F(C.ochre)}"/>` });
}
function balls(s, [x, y], F) { BUDGET.forEach(([d, v, c]) => { const r = Math.sqrt(v / 182) * 0.68; s.shade(x + d, y, r, r * 0.8); s.ball(x + d, y, r, r, F(c)); }); }
function blocks(s, [x, y], F) { const h = [1.48, 1.2, 1.1, 1.3, 1.0, 0.9, 0.7, 0.8]; for (let r = 1; r >= 0; r--) for (let c = 0; c < 4; c++) s.box(x + (c - 1.5) * 0.62, y + (r - 0.5) * 0.7, 0, 0.58, 0.66, h[r * 4 + c] * 0.75, F([C.green, C.mint, C.sand, C.mint][(r * 3 + c) % 4])); } // the district map

// the one scene: six charts on a round board
function ring(cam, o = {}) {
  const s = scene(cam), R = [6.35, 5.7];
  if (o.board !== false) {
    s.add(`<polygon points="${s.ring(0, 0, R[0] * 1.08, 60, R[1] * 1.12).map((p) => s.P([p[0], p[1], -0.95]).map((n) => n.toFixed(1)).join(",")).join(" ")}" fill="#4a3617" opacity=".26" filter="url(#softer)"/>`, [0, 0, 0], { layer: -3 });
    [C.teal, C.sand, C.coral, C.cream].forEach((c, i) => { const e = (3 - i) * 0.05; s.prism(s.ring(0, 0, R[0] + e, 72, R[1] + e), -0.17 * (4 - i), 0.17, c, { layer: -2 + i * 0.1 }); });
  } else s.flat([[-40, -16], [40, -16], [40, 8], [-40, 8]], "#ecdfbf");
  s.flat(s.ring(0, 0, 2.15, 48, 1.75), "#eadcc0");
  const F = o.focus ? fade : (c) => c;
  mainChart(s, STOPS[0]); ringChart(s, STOPS[1], F); people(s, STOPS[2], F); lineChart(s, STOPS[3], F); balls(s, STOPS[4], F); blocks(s, STOPS[5], F);
  return s;
}
/* ── the main chart, flat. state 1: the columns start to grow, 2: all of them, 3: only the leader stays bright ── */
const flatChart = (x, y, w, h, state, r = 5) => { const g = w / 8, bw = g * 0.7; const H = (v) => v / 640 * h * (state === 1 ? 0.35 : 1); return HOMES.map((v, i) => rrect(x + (i + 0.5) * g - bw / 2, y + h - H(v), bw, H(v), r, i ? (state === 3 ? fade(C.teal) : C.teal) : C.red)).join("") + rrect(x, y + h, w, r > 3 ? 5 : 3, 1.5, C.ink); };
const front = (x, y, w, h, zoom, cy) => windowed(x, y, w, h, 20, sky(x, y, w, h) + ring({ yaw: 0, pitch: 19, zoom, at: [0, 0, 1], cx: 544, cy }, { board: false }).svg());
const icon = (cx, cy, zoom, draw) => { const s = scene({ yaw: 0, pitch: 12, zoom, at: [0, 0, 0], cx, cy }); draw(s); return s.svg(); };
// twenty people, one in colour (about 5%); one drawing used twenty times keeps the file small
const crowd = (cx, cy) => { const one = (c) => icon(0, 0, 66, (s) => s.person(0, 0, c, { s: 0.8 })); return `<defs><g id="who">${one(C.stone)}</g></defs>` + [...Array(20).keys()].map((i) => { const x = cx + (i % 10 - 4.5) * 18, y = cy - (i < 10 ? 46 : 0); return i === 10 ? `<g transform="translate(${x} ${y})">${one(C.ochre)}</g>` : `<use href="#who" x="${x}" y="${y}"/>`; }).join(""); };
const ROUTE = [...Array(41).keys()].map((i) => { const a = -Math.PI / 2 + i / 40 * 2 * Math.PI; return [2.15 * Math.cos(a), 1.75 * Math.sin(a), 0.04]; });
export default {
  "3d": [
    { alt: "Six different 3D charts standing in a ring on a round board, seen from above", draw: () => { const s = ring({ yaw: 14, pitch: 42, zoom: 66, at: [0, 0, 0.4], cx: 528 }); return picture(s.svg() + scroll(0)); } },
    { alt: "The film camera in the middle turns along a dashed circle, with a numbered stop at each of the six charts", draw: () => { const s = ring({ yaw: -10, pitch: 46, zoom: 66, at: [0, 0, 0.5], cx: 528 }); s.line(ROUTE, C.red, { straight: true }); STOPS.forEach(([x, y], i) => { const k = 1 / Math.hypot(x / 2.15, y / 1.75); s.pin(x * k, y * k, 0.04, i + 1, { size: 0.85 }); }); s.camera(0, -0.3, 0.04, { size: 1.1 }); return picture(s.svg() + scroll(0.5)); } },
    { alt: "Close to one chart: the tallest column is red, with a caption card beside it", draw: () => { const s = ring({ yaw: 9, pitch: 20, zoom: 100, at: [0, -3.7, 1.5], cx: 532, cy: 428 }, { focus: true }); return picture(s.svg() + card(48, 516, 270, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the six charts and a headline", draw: () => picture(page(front(PAGE.x, PAGE.y, PAGE.w, 440, 70, 306) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "Three big numbers with a small drawing under each, above the picture of the charts", nums: ["412,000", "€1,240", "5.2%"], draw: () => picture(page(
      icon(285, 262, 66, (s) => { for (let i = 0; i < 4; i++) s.person((i - 1.5) * 0.55, 0, i ? C.mint : C.ochre, { s: 1.5 }); }) +
      icon(555, 262, 66, (s) => { s.house(-0.3, 0, { w: 1.3, d: 0.8, h: 0.75, roofH: 0.5, roof: C.ochre, wall: "#ecd9b0", chimney: false }); s.coins(0.85, -0.1, 6); }) +
      crowd(825, 262) +
      [285, 555, 825].map((x) => rrect(x - 90, 292, 180, 12, 6, "#b9b0a0") + rrect(x - 55, 314, 110, 12, 6, "#b9b0a0")).join("") + front(PAGE.x, 360, PAGE.w, 348, 55, 538)) + scroll(0.5)) },
    { alt: "The new homes as a flat chart, three small pictures of its steps, and the closing picture below", draw: () => picture(page(rrect(184, 76, 330, 20, 8, C.ink) + flatChart(184, 114, 500, 256, 2) + stepCards(752, 72, 150, 88, 22, 2, (x, y, w, h, n) => flatChart(x, y, w, h, n, 2), { down: true }) + front(PAGE.x, 402, PAGE.w, 306, 49, 560)) + scroll(1)) },
  ],
};
